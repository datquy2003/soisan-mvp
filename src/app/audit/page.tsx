import { redirect } from "next/navigation";

export default function AuditIndexRedirectPage() {
  redirect("/dashboard");
}
