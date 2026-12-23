# arm64 (Graviton) Ubuntu 24.04 LTS. Name pattern verified against the
# Canonical (099720109477) catalog; mirrors the amd64 name with the
# arch swapped. most_recent + filter is resilient: a wrong pattern errors at
# plan time rather than booting a stale image.
data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"]

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }

  filter {
    name   = "architecture"
    values = ["arm64"]
  }
}

data "aws_availability_zones" "available" {
  state = "available"
}
