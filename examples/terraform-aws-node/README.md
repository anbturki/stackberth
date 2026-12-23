# AWS nodes with Terraform

Creates empty Ubuntu 24.04 arm64 machines for a Stackberth cluster: a VPC, a public subnet, a security group, an SSH key and one EC2 instance per node. It does not install the cluster. AWS charges for these resources.

You need Terraform 1.10 or later and AWS credentials.

## Use it

1. Create `terraform.tfvars`:

   ```hcl
   name_prefix       = "demo"
   environment       = "prod"
   ssh_public_key    = "ssh-ed25519 AAAA..."
   ssh_allowed_cidrs = ["203.0.113.10/32"]

   nodes = {
     cp-1 = {
       role          = "server"
       instance_type = "t4g.large"
     }
     worker-1 = {
       role          = "agent"
       instance_type = "t4g.large"
     }
   }
   ```

2. Create the machines:

   ```bash
   export AWS_REGION=us-east-1
   terraform init
   terraform plan
   terraform apply
   ```

3. Get the addresses with `terraform output nodes`, and connect with `ssh ubuntu@PUBLIC_IP`.
4. Create a host cluster in the console. Run its install command on the server node and its worker command on the others. See [Clusters](https://anbturki.github.io/stackberth/docs/clusters).

## Notes

- Instance types must be Graviton (arm64), such as `t4g` or `m7g`.
- `ssh_allowed_cidrs` allows every address by default. Set it to your own.
- `role` is only a tag. The command you run decides the node's role.
- Ports 80 and 443 are open to `public_ingress_cidrs`. Set it to `[]` if apps use Cloudflare Tunnel.
- Public addresses change when an instance stops and starts.
- Root disks are 30 GB, encrypted, and deleted with the instance. Set `root_volume_size` per node for more. Databases and images use this disk.
- A newer Ubuntu image does not replace running nodes.
- `terraform destroy` deletes the nodes and all data on them.
