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
