data "aws_iam_openid_connect_provider" "github" {
  count = var.create_oidc_provider ? 0 : 1
  url   = "https://token.actions.githubusercontent.com"
}

resource "aws_iam_openid_connect_provider" "github" {
  count          = var.create_oidc_provider ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

resource "aws_iam_role" "deploy" {
  name                 = "kolla-deploy"
  description          = "GitHub Actions on the main branch"
  max_session_duration = 3600

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = one(concat(data.aws_iam_openid_connect_provider.github[*].arn, aws_iam_openid_connect_provider.github[*].arn)) }
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = var.github_subject
        }
      }
    }]
  })
}

# The most the app's own role can ever do. The deploy role may only create or change that role while this
# boundary is attached, so a bad deploy cannot turn into control over the rest of the account.
resource "aws_iam_policy" "boundary" {
  name = "kolla-boundary"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:*Item", "dynamodb:Query"]
        Resource = ["${local.table}", "${local.table}/index/*"]
      },
      {
        Effect   = "Allow"
        Action   = ["ssm:GetParameter", "ssm:GetParameters"]
        Resource = local.parameters
      },
      {
        Effect    = "Allow"
        Action    = "kms:Decrypt"
        Resource  = "arn:aws:kms:eu-north-1:${local.account}:key/*"
        Condition = { StringEquals = { "kms:ViaService" = "ssm.eu-north-1.amazonaws.com" } }
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${local.logs}:*"
      },
    ]
  })
}

locals {
  regional   = "eu-north-1:${local.account}"
  table      = "arn:aws:dynamodb:${local.regional}:table/kolla"
  parameters = "arn:aws:ssm:${local.regional}:parameter/kolla/*"
  logs       = "arn:aws:logs:${local.regional}:log-group:/aws/lambda/kolla-*"
  app_role   = "arn:aws:iam::${local.account}:role/kolla-api"
  cloudfront = "arn:aws:cloudfront::${local.account}"

  distributions = [for part in var.cloudfront_parts : "${local.cloudfront}:${part}" if startswith(part, "distribution/")]
  other_parts   = [for part in var.cloudfront_parts : "${local.cloudfront}:${part}" if !startswith(part, "distribution/")]
}

# Everything infra/app needs, and no more. Deleting the table or the secrets is left out on purpose.
resource "aws_iam_role_policy" "deploy" {
  name = "deploy"
  role = aws_iam_role.deploy.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "StateList"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.state.arn
      },
      {
        Sid      = "State"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = "${aws_s3_bucket.state.arn}/app/terraform.tfstate*"
      },
      {
        Sid      = "StateUnlock"
        Effect   = "Allow"
        Action   = "s3:DeleteObject"
        Resource = "${aws_s3_bucket.state.arn}/app/terraform.tfstate.tflock"
      },
      {
        Sid    = "WebBucket"
        Effect = "Allow"
        Action = [
          "s3:CreateBucket",
          "s3:DeleteBucket",
          "s3:DeleteBucketPolicy",
          "s3:Get*",
          "s3:List*",
          "s3:PutBucketPolicy",
          "s3:PutBucketPublicAccessBlock",
          "s3:PutBucketTagging",
          "s3:TagResource",
          "s3:UntagResource",
        ]
        Resource = "arn:aws:s3:::kolla-web-*"
      },
      {
        Sid      = "WebFiles"
        Effect   = "Allow"
        Action   = ["s3:AbortMultipartUpload", "s3:DeleteObject", "s3:GetObject", "s3:PutObject"]
        Resource = "arn:aws:s3:::kolla-web-*/*"
      },
      {
        Sid    = "Table"
        Effect = "Allow"
        Action = [
          "dynamodb:CreateTable",
          "dynamodb:Describe*",
          "dynamodb:ListTagsOfResource",
          "dynamodb:TagResource",
          "dynamodb:UntagResource",
          "dynamodb:UpdateContinuousBackups",
          "dynamodb:UpdateTable",
          "dynamodb:UpdateTimeToLive",
        ]
        Resource = [local.table, "${local.table}/index/*"]
      },
      {
        Sid    = "Parameters"
        Effect = "Allow"
        Action = [
          "ssm:AddTagsToResource",
          "ssm:GetParameter",
          "ssm:GetParameters",
          "ssm:ListTagsForResource",
          "ssm:PutParameter",
          "ssm:RemoveTagsFromResource",
        ]
        Resource = local.parameters
      },
      {
        Sid    = "Function"
        Effect = "Allow"
        Action = [
          "lambda:AddPermission",
          "lambda:CreateAlias",
          "lambda:CreateFunction",
          "lambda:CreateFunctionUrlConfig",
          "lambda:DeleteAlias",
          "lambda:DeleteFunction",
          "lambda:DeleteFunctionUrlConfig",
          "lambda:Get*",
          "lambda:List*",
          "lambda:PublishVersion",
          "lambda:RemovePermission",
          "lambda:TagResource",
          "lambda:UntagResource",
          "lambda:UpdateAlias",
          "lambda:UpdateFunctionCode",
          "lambda:UpdateFunctionConfiguration",
          "lambda:UpdateFunctionUrlConfig",
        ]
        Resource = "arn:aws:lambda:${local.regional}:function:kolla-*"
      },
      {
        Sid    = "AppRole"
        Effect = "Allow"
        Action = [
          "iam:DeleteRole",
          "iam:GetRole",
          "iam:GetRolePolicy",
          "iam:ListAttachedRolePolicies",
          "iam:ListInstanceProfilesForRole",
          "iam:ListRolePolicies",
          "iam:ListRoleTags",
          "iam:TagRole",
          "iam:UntagRole",
          "iam:UpdateAssumeRolePolicy",
        ]
        Resource = local.app_role
      },
      {
        Sid       = "AppRoleInsideBoundary"
        Effect    = "Allow"
        Action    = ["iam:CreateRole", "iam:DeleteRolePolicy", "iam:PutRolePermissionsBoundary", "iam:PutRolePolicy"]
        Resource  = local.app_role
        Condition = { StringEquals = { "iam:PermissionsBoundary" = aws_iam_policy.boundary.arn } }
      },
      {
        Sid       = "PassAppRole"
        Effect    = "Allow"
        Action    = "iam:PassRole"
        Resource  = local.app_role
        Condition = { StringEquals = { "iam:PassedToService" = "lambda.amazonaws.com" } }
      },
      {
        Sid    = "Logs"
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup",
          "logs:DeleteLogGroup",
          "logs:DeleteMetricFilter",
          "logs:DescribeMetricFilters",
          "logs:ListTagsForResource",
          "logs:PutMetricFilter",
          "logs:PutRetentionPolicy",
          "logs:TagResource",
          "logs:UntagResource",
        ]
        Resource = [local.logs, "${local.logs}:*"]
      },
      {
        Sid    = "Alarms"
        Effect = "Allow"
        Action = [
          "cloudwatch:DeleteAlarms",
          "cloudwatch:ListTagsForResource",
          "cloudwatch:PutMetricAlarm",
          "cloudwatch:TagResource",
          "cloudwatch:UntagResource",
        ]
        Resource = "arn:aws:cloudwatch:${local.regional}:alarm:kolla-*"
      },
      {
        Sid    = "AlarmTopic"
        Effect = "Allow"
        Action = [
          "sns:CreateTopic",
          "sns:DeleteTopic",
          "sns:GetSubscriptionAttributes",
          "sns:GetTopicAttributes",
          "sns:ListSubscriptionsByTopic",
          "sns:ListTagsForResource",
          "sns:SetTopicAttributes",
          "sns:Subscribe",
          "sns:TagResource",
          "sns:Unsubscribe",
          "sns:UntagResource",
        ]
        Resource = "arn:aws:sns:${local.regional}:kolla-*"
      },
      {
        Sid      = "Budget"
        Effect   = "Allow"
        Action   = ["budgets:ListTagsForResource", "budgets:ModifyBudget", "budgets:TagResource", "budgets:UntagResource", "budgets:ViewBudget"]
        Resource = "arn:aws:budgets::${local.account}:budget/kolla-*"
      },
      {
        Sid    = "CloudFrontFunctions"
        Effect = "Allow"
        Action = [
          "cloudfront:DeleteFunction",
          "cloudfront:PublishFunction",
          "cloudfront:UpdateFunction",
        ]
        Resource = "${local.cloudfront}:function/kolla-*"
      },
      {
        Sid       = "NewDistribution"
        Effect    = "Allow"
        Action    = "cloudfront:CreateDistribution"
        Resource  = "*"
        Condition = { StringEquals = { "aws:RequestTag/Project" = "kolla" } }
      },
      {
        # Creating with tags needs this too. A distribution tagged for another project cannot be taken over, but one
        # without a Project tag can, until cloudfront_parts names ours.
        Sid      = "TagOurs"
        Effect   = "Allow"
        Action   = "cloudfront:TagResource"
        Resource = concat(local.distributions, ["${local.cloudfront}:function/kolla-*"])
        Condition = {
          StringEquals         = { "aws:RequestTag/Project" = "kolla" }
          StringEqualsIfExists = { "aws:ResourceTag/Project" = "kolla" }
        }
      },
      {
        Sid       = "OurDistribution"
        Effect    = "Allow"
        Action    = ["cloudfront:CreateInvalidation", "cloudfront:DeleteDistribution", "cloudfront:UpdateDistribution"]
        Resource  = local.distributions
        Condition = { StringEquals = { "aws:ResourceTag/Project" = "kolla" } }
      },
      {
        # These have random ids and no tags, so only cloudfront_parts can narrow them to this project.
        Sid    = "CloudFrontParts"
        Effect = "Allow"
        Action = [
          "cloudfront:DeleteOriginAccessControl",
          "cloudfront:DeleteOriginRequestPolicy",
          "cloudfront:DeleteResponseHeadersPolicy",
          "cloudfront:UpdateOriginAccessControl",
          "cloudfront:UpdateOriginRequestPolicy",
          "cloudfront:UpdateResponseHeadersPolicy",
        ]
        Resource = local.other_parts
      },
      {
        # AWS has no narrower form of the create actions, and the rest only read.
        Sid    = "AccountWide"
        Effect = "Allow"
        Action = [
          "cloudfront:CreateFunction",
          "cloudfront:CreateOriginAccessControl",
          "cloudfront:CreateOriginRequestPolicy",
          "cloudfront:CreateResponseHeadersPolicy",
          "cloudfront:DescribeFunction",
          "cloudfront:Get*",
          "cloudfront:List*",
          "cloudwatch:DescribeAlarms",
          "logs:DescribeLogGroups",
          "ssm:DescribeParameters",
        ]
        Resource = "*"
      },
    ]
  })
}
