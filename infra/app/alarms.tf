locals {
  alarms = {
    errors = {
      metric    = "Url5xxCount"
      statistic = "Sum"
      threshold = 3
      periods   = 1
    }
    throttles = {
      metric    = "Throttles"
      statistic = "Sum"
      threshold = 5
      periods   = 1
    }
    slow = {
      metric    = "Duration"
      statistic = "p95"
      threshold = 3000
      periods   = 3
    }
  }
}

resource "aws_sns_topic" "alarms" {
  name = "kolla-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count = nonsensitive(var.alarm_email == null) ? 0 : 1

  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

resource "aws_cloudwatch_metric_alarm" "api" {
  for_each = local.alarms

  alarm_name          = "kolla-api-${each.key}"
  namespace           = "AWS/Lambda"
  metric_name         = each.value.metric
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = each.value.statistic == "Sum" ? "Sum" : null
  extended_statistic  = each.value.statistic == "Sum" ? null : each.value.statistic
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  period              = 300
  evaluation_periods  = each.value.periods
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

# The API answers the same whether a mail was sent or not, so that nobody learns who has an account. This tells us instead.
resource "aws_cloudwatch_log_metric_filter" "mail" {
  name           = "kolla-mail-failed"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "?\"mail failed\" ?\"invite failed\""

  metric_transformation {
    namespace = "Kolla"
    name      = "MailFailed"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "mail" {
  alarm_name          = "kolla-mail-failed"
  namespace           = aws_cloudwatch_log_metric_filter.mail.metric_transformation[0].namespace
  metric_name         = aws_cloudwatch_log_metric_filter.mail.metric_transformation[0].name
  statistic           = "Sum"
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  period              = 300
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

resource "aws_budgets_budget" "monthly" {
  count = var.monthly_budget_usd > 0 ? 1 : 0

  name         = "kolla-monthly"
  budget_type  = "COST"
  limit_amount = var.monthly_budget_usd
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "FORECASTED"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alarm_email]
  }

  # AWS makes no forecast before it has seen about five weeks of use.
  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "ACTUAL"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.alarm_email]
  }
}
