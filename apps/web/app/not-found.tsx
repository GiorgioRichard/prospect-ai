import Link from "next/link";

export default function NotFound() {
  return (
    <main id="conteudo" className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Página não encontrada</h1>
      <p className="mt-2 text-muted">O endereço não existe ou você não tem acesso a ele.</p>
      <Link href="/" className="mt-4 inline-block text-primary underline">
        Voltar ao início
      </Link>
    </main>
  );
}
