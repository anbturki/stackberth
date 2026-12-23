output "nodes" {
  description = "Node short-name -> { name, public_ip, private_ip, role }. SSH: ssh ubuntu@<public_ip>."
  value = {
    for k, v in var.nodes : k => {
      name       = "${var.name_prefix}-${k}"
      public_ip  = aws_instance.node[k].public_ip
      private_ip = aws_instance.node[k].private_ip
      role       = v.role
    }
  }
}

output "vpc_id" {
  value = aws_vpc.main.id
}

output "subnet_id" {
  value = aws_subnet.public.id
}

output "security_group_id" {
  value = aws_security_group.nodes.id
}
