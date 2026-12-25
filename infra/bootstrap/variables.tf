variable "create_oidc_provider" {
  description = "Create the GitHub OIDC provider. Leave false when the account already has one: other projects may use it."
  type        = bool
  default     = false
}

# GitHub puts the owner and repository ids in the token, so a new repository with the same name is not trusted.
# See it with: gh api repos/<owner>/<repo>/actions/oidc/customization/sub
variable "github_subject" {
  description = "The only GitHub token subject that may deploy."
  type        = string
  default     = "repo:Lamo2real@143636021/expense-tracker@1510501600:ref:refs/heads/main"

  validation {
    condition     = can(regex("^repo:[^*?]+:ref:refs/heads/main$", var.github_subject))
    error_message = "The subject must name one repository and the main branch, without wildcards."
  }
}

# The ids do not exist before the first deploy. After it, narrow the role to them, here and in every later apply:
# terraform -chdir=infra/bootstrap apply -var "cloudfront_parts=$(terraform -chdir=infra/app output -json cloudfront_parts)"
# To let a deploy replace one of these parts, apply without it first.
variable "cloudfront_parts" {
  description = "What the deploy role may change in CloudFront. The default covers every project in the account."
  type        = list(string)
  default     = ["distribution/*", "origin-access-control/*", "origin-request-policy/*", "response-headers-policy/*"]

  validation {
    condition = alltrue([
      for kind in ["distribution", "origin-access-control", "origin-request-policy", "response-headers-policy"] :
      anytrue([for part in var.cloudfront_parts : can(regex("^${kind}/([A-Za-z0-9-]+|[*])$", part))])
    ])
    error_message = "Name at least one part of each kind, as in the cloudfront_parts output of infra/app."
  }
}
