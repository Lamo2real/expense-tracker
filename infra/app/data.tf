resource "aws_dynamodb_table" "main" {
  name                        = "kolla"
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "pk"
  range_key                   = "sk"
  deletion_protection_enabled = true

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  attribute {
    name = "gsi1pk"
    type = "S"
  }

  attribute {
    name = "gsi1sk"
    type = "S"
  }

  global_secondary_index {
    name            = "gsi1"
    projection_type = "ALL"

    key_schema {
      attribute_name = "gsi1pk"
      key_type       = "HASH"
    }

    key_schema {
      attribute_name = "gsi1sk"
      key_type       = "RANGE"
    }
  }

  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = true
  }

  lifecycle {
    prevent_destroy = true
  }
}

# Real values are set by hand. The placeholder is write-only and sent once, so Terraform
# neither overwrites a real value nor stores it in the state.
resource "aws_ssm_parameter" "secret" {
  for_each = {
    OWNER_EMAIL_PARAM    = "/kolla/owner-email"
    GMAIL_USER_PARAM     = "/kolla/gmail-user"
    GMAIL_PASSWORD_PARAM = "/kolla/gmail-password"
    BANK_APP_PARAM       = "/kolla/bank-app"
    BANK_KEY_PARAM       = "/kolla/bank-key"
  }

  name             = each.value
  type             = "SecureString"
  value_wo         = "unset"
  value_wo_version = 1

  lifecycle {
    prevent_destroy = true
  }
}
