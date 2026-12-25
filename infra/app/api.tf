locals {
  api_name = "kolla-api"
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.api_name}"
  retention_in_days = 7 # the lines hold a time and a route, so they do not stay longer than we need them
}

data "aws_caller_identity" "current" {}

# The boundary comes from infra/bootstrap. The deploy role may not create this role without it.
resource "aws_iam_role" "api" {
  name                 = local.api_name
  permissions_boundary = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/kolla-boundary"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

# SecureStrings use the AWS managed key, whose own policy lets this account decrypt through SSM.
resource "aws_iam_role_policy" "api" {
  name = "app"
  role = aws_iam_role.api.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "dynamodb:GetItem",
          "dynamodb:BatchGetItem",
          "dynamodb:PutItem",
          "dynamodb:UpdateItem",
          "dynamodb:DeleteItem",
          "dynamodb:BatchWriteItem",
          "dynamodb:Query",
        ]
        Resource = aws_dynamodb_table.main.arn
      },
      {
        Effect   = "Allow"
        Action   = "dynamodb:Query"
        Resource = "${aws_dynamodb_table.main.arn}/index/gsi1"
      },
      {
        Effect   = "Allow"
        Action   = "ssm:GetParameters"
        Resource = [for p in aws_ssm_parameter.secret : p.arn]
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.api.arn}:*"
      },
    ]
  })
}

# IAM answers before a new permission works everywhere, and a snapshot that cannot read the table fails.
# Runs only when the role or its policy changes.
resource "terraform_data" "api_permissions_ready" {
  triggers_replace = [aws_iam_role.api.unique_id, aws_iam_role_policy.api.policy]

  provisioner "local-exec" {
    command = "sleep 30"
  }
}

# No reserved concurrency: new accounts have a limit of 10 and AWS refuses to reserve any of it.
resource "aws_lambda_function" "api" {
  function_name    = local.api_name
  description      = var.release # a new one publishes a new version, also when the last one failed
  role             = aws_iam_role.api.arn
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "app.main.handler"
  memory_size      = 1024 # CPU follows memory: faster restore, TLS and JSON
  timeout          = 20
  publish          = true

  environment {
    variables = merge(
      { TABLE = aws_dynamodb_table.main.name },
      { for env, p in aws_ssm_parameter.secret : env => p.name },
    )
  }

  snap_start {
    apply_on = "PublishedVersions"
  }

  logging_config {
    log_format       = "JSON"
    log_group        = aws_cloudwatch_log_group.api.name
    system_log_level = "WARN"
  }

  # The code reads the table while the snapshot is taken.
  depends_on = [terraform_data.api_permissions_ready]
}

# Terraform does not notice a failed snapshot. This stops the deploy before the alias moves to a broken version.
resource "terraform_data" "api_version_ready" {
  triggers_replace = [aws_lambda_function.api.version]

  provisioner "local-exec" {
    command = join(" ", [
      "aws lambda wait published-version-active --region ${aws_lambda_function.api.region}",
      "--function-name ${aws_lambda_function.api.function_name} --qualifier ${aws_lambda_function.api.version}",
    ])
  }
}

resource "aws_lambda_alias" "live" {
  name             = "live"
  function_name    = aws_lambda_function.api.function_name
  function_version = aws_lambda_function.api.version

  depends_on = [terraform_data.api_version_ready]
}

resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  qualifier          = aws_lambda_alias.live.name
  authorization_type = "AWS_IAM"
}

# CloudFront needs both permissions, and only this distribution gets them.
resource "aws_lambda_permission" "cloudfront_url" {
  statement_id           = "CloudFrontInvokeFunctionUrl"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.api.function_name
  qualifier              = aws_lambda_alias.live.name
  principal              = "cloudfront.amazonaws.com"
  source_arn             = aws_cloudfront_distribution.main.arn
  function_url_auth_type = "AWS_IAM"
}

resource "aws_lambda_permission" "cloudfront_invoke" {
  statement_id             = "CloudFrontInvokeFunction"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.api.function_name
  qualifier                = aws_lambda_alias.live.name
  principal                = "cloudfront.amazonaws.com"
  source_arn               = aws_cloudfront_distribution.main.arn
  invoked_via_function_url = true
}
