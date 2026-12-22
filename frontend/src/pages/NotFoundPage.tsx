import { Link } from 'react-router';

export default function NotFoundPage() {
  return (
    <main className="flex flex-col items-center justify-center min-h-screen gap-3 p-6 text-center">
      <h1 className="font-display text-2xl text-slate-900">Página no encontrada</h1>
      <p className="text-slate-500 text-sm">La dirección que abriste no existe o cambió.</p>
      <Link to="/" className="btn-primary">
        Ir al inicio
      </Link>
    </main>
  );
}
