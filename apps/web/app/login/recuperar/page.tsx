import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Card } from "@/components/ui";
import { ResetRequestForm } from "./reset-form";

export const metadata: Metadata = { title: "Recuperar senha" };

export default function RecoverPasswordPage() {
  return (
    <AuthShell
      title="Recuperar senha"
      description="Informe o e-mail da sua conta. Enviaremos um link para você criar uma senha nova."
    >
      <Card>
        <ResetRequestForm />
      </Card>
      <p className="text-sm">
        <Link href="/login" className="text-primary underline underline-offset-4">
          Voltar para Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
