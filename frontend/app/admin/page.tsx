import { CatalogAdmin } from "@/components/admin/CatalogAdmin";
import "@/styles/admin.css";

export const metadata = {
  title: "Quản trị kho nhạc · MeloBiz",
  robots: { index: false },
};

export default function AdminPage() {
  return <CatalogAdmin />;
}
