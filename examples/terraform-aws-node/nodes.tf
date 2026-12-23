resource "aws_key_pair" "operator" {
  key_name   = "${var.name_prefix}-operator"
  public_key = var.ssh_public_key

  tags = merge(local.common_tags, { Name = "${var.name_prefix}-operator" })
}

resource "aws_instance" "node" {
  for_each = var.nodes

  ami                         = data.aws_ami.ubuntu.id
  instance_type               = each.value.instance_type
  subnet_id                   = aws_subnet.public.id
  vpc_security_group_ids      = [aws_security_group.nodes.id]
  associate_public_ip_address = true
  key_name                    = aws_key_pair.operator.key_name

  # No user_data on purpose: these are empty boxes. The operator runs the
  # console's install.sh (curl /i/<host-id> | sudo bash), which installs K3s +
  # Cilium + Tailscale and hands the cluster back to the console.

  root_block_device {
    volume_size           = each.value.root_volume_size
    volume_type           = "gp3"
    encrypted             = true
    delete_on_termination = true

    tags = merge(local.common_tags, { Name = "root-${var.name_prefix}-${each.key}" })
  }

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
    instance_metadata_tags      = "enabled"
  }

  tags = merge(
    local.common_tags,
    {
      Name = "${var.name_prefix}-${each.key}"
      Role = each.value.role
    },
    each.value.labels,
  )

  # A newer Ubuntu AMI release should not silently force-replace a running,
  # bootstrapped node. Replace deliberately with `terraform apply -replace=...`.
  lifecycle {
    ignore_changes = [ami]
  }
}
