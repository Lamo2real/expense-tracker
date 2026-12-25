variable "lambda_zip" {
  description = "Path to the Lambda package built by CI."
  type        = string
  default     = "../../backend/build/lambda.zip"
}

variable "release" {
  description = "Names this deploy. CI sends a new one for every run."
  type        = string
  default     = null
}

variable "domain_name" {
  description = "Optional custom domain. Point its DNS at the distribution_domain output."
  type        = string
  default     = null
}

variable "certificate_arn" {
  description = "Issued ACM certificate for domain_name. CloudFront needs it in us-east-1."
  type        = string
  default     = null

  validation {
    condition     = (var.certificate_arn == null) == (var.domain_name == null)
    error_message = "Set domain_name and certificate_arn together, or neither."
  }

  validation {
    condition     = var.certificate_arn == null || can(regex("^arn:aws:acm:us-east-1:", var.certificate_arn))
    error_message = "The certificate must be in us-east-1."
  }
}

variable "alarm_email" {
  description = "Optional address for alarms and the budget. AWS sends it a link to confirm."
  type        = string
  sensitive   = true # keeps it out of public CI logs
  default     = null
}

variable "monthly_budget_usd" {
  description = "Optional budget for the whole AWS account. 0 means no budget."
  type        = number
  default     = 0

  validation {
    condition     = var.monthly_budget_usd == 0 || (var.monthly_budget_usd > 0 && var.alarm_email != null)
    error_message = "A budget must be positive and needs alarm_email."
  }
}
