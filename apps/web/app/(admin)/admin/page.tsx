import { redirect } from "next/navigation";

export default function AdminIndexPage() {
  redirect("/admin/host-clusters");
}
