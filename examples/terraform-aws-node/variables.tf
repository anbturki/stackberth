variable "name_prefix" {
  description = "Prefix for every resource Name tag and the node hostname suffix base."
  type        = string
}

variable "environment" {
  description = "Environment name (prod, staging, ...). Tag only."
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC."
  type        = string
  default     = "10.0.0.0/16"
}

variable "subnet_cidr" {
  description = "CIDR block for the public subnet."
  type        = string
  default     = "10.0.1.0/24"
}

variable "ssh_public_key" {
  description = "Operator SSH public key (OpenSSH format), installed as the `ubuntu` user. The only way in until install.sh brings up Tailscale SSH; close port 22 afterwards if desired."
  type        = string
}

variable "ssh_allowed_cidrs" {
  description = "CIDRs allowed SSH (port 22). Key-only auth (no passwords), but restrict to your operator IP in production. Defaults to anywhere for first-boot convenience."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "public_ingress_cidrs" {
  description = "CIDRs allowed HTTP/HTTPS (80/443) for the cluster's eventual Cilium ingress. Nothing listens until the ingress + LB are wired, so opening early is harmless."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "nodes" {
  description = <<-EOT
    Nodes to create. Map key = short hostname (cp-1, worker-1), used as the Name
    tag suffix. `role` is informational here (K3s server/agent is decided by
    install.sh, not Terraform). `instance_type` must be a Graviton (arm64) type.
  EOT
  type = map(object({
    role             = string
    instance_type    = string
    labels           = optional(map(string), {})
    root_volume_size = optional(number, 30)
  }))

  validation {
    condition     = alltrue([for k, v in var.nodes : contains(["server", "agent"], v.role)])
    error_message = "Each node's role must be 'server' or 'agent'."
  }
}
