locals {
  common_tags = {
    Project     = var.name_prefix
    Environment = var.environment
    ManagedBy   = "terraform"
    Module      = "aws-box"
    Application = "k3s-cluster"
  }
}
