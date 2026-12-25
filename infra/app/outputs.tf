output "url" {
  value = "https://${coalesce(var.domain_name, aws_cloudfront_distribution.main.domain_name)}"
}

output "bucket" {
  value = aws_s3_bucket.web.bucket
}

output "distribution_id" {
  value = aws_cloudfront_distribution.main.id
}

output "distribution_domain" {
  value = aws_cloudfront_distribution.main.domain_name
}

output "function_name" {
  value = aws_lambda_function.api.function_name
}

# For the cloudfront_parts variable of infra/bootstrap.
output "cloudfront_parts" {
  value = concat(
    ["distribution/${aws_cloudfront_distribution.main.id}"],
    [for control in aws_cloudfront_origin_access_control.main : "origin-access-control/${control.id}"],
    ["origin-request-policy/${aws_cloudfront_origin_request_policy.brand.id}"],
    ["response-headers-policy/${aws_cloudfront_response_headers_policy.security.id}"],
  )
}
