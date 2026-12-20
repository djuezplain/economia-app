import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <main>
      <h1>Página no encontrada</h1>
      <p>La dirección que has abierto no existe.</p>
      <p>
        <Link to="/" className="btn btn-primary">
          Volver a Inicio
        </Link>
      </p>
    </main>
  );
}
