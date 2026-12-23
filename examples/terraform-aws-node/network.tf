resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-vpc" })
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
  tags   = merge(local.common_tags, { Name = "${var.name_prefix}-igw" })
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = var.subnet_cidr
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = false

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-public" })
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-public-rt" })
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

resource "aws_security_group" "nodes" {
  name        = "${var.name_prefix}-nodes"
  description = "Cluster nodes: SSH from operator CIDRs, public 80/443, all intra-cluster, all egress. K3s API (6443) stays tailnet-only - the console reaches it over Tailscale."
  vpc_id      = aws_vpc.main.id

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-nodes-sg" })
}

resource "aws_vpc_security_group_ingress_rule" "ssh" {
  for_each = toset(var.ssh_allowed_cidrs)

  security_group_id = aws_security_group.nodes.id
  cidr_ipv4         = each.value
  from_port         = 22
  to_port           = 22
  ip_protocol       = "tcp"
  description       = "SSH (key-only) to run install.sh before Tailscale SSH takes over"

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-ssh-${each.value}" })
}

resource "aws_vpc_security_group_ingress_rule" "http" {
  for_each = toset(var.public_ingress_cidrs)

  security_group_id = aws_security_group.nodes.id
  cidr_ipv4         = each.value
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
  description       = "HTTP ingress (Cilium)"

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-http-${each.value}" })
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  for_each = toset(var.public_ingress_cidrs)

  security_group_id = aws_security_group.nodes.id
  cidr_ipv4         = each.value
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
  description       = "HTTPS ingress (Cilium)"

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-https-${each.value}" })
}

# All traffic between nodes in this SG. cp<->worker (K3s apiserver, kubelet,
# Cilium) runs over the VPC private network, not the tailnet - install.sh pins
# Cilium's k8sServiceHost to the server's VPC IP.
resource "aws_vpc_security_group_ingress_rule" "internal" {
  security_group_id            = aws_security_group.nodes.id
  referenced_security_group_id = aws_security_group.nodes.id
  ip_protocol                  = "-1"
  description                  = "All traffic between cluster nodes"

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-internal" })
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.nodes.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
  description       = "All outbound (package mirrors, container pulls, Tailscale, console)"

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-egress-all" })
}
