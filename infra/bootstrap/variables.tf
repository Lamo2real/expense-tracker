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
