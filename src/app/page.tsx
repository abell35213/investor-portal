import { redirect } from "next/navigation";

/** The proxy sends signed-in users to their role's home; everyone else signs in. */
export default function Home() {
  redirect("/login");
}
