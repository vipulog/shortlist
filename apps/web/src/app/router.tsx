import { Navigate, RouterProvider, createBrowserRouter } from 'react-router';
import { AppShell } from './AppShell.js';

function RoutePlaceholder({ title }: { title: string }) {
  return (
    <section className="rounded-md border border-border bg-surface p-6">
      <h1 className="text-lg font-medium">{title}</h1>
      <p className="mt-2 text-sm text-ink-secondary">Not implemented yet.</p>
    </section>
  );
}

const router = createBrowserRouter([
  { path: '/setup', element: <RoutePlaceholder title="Setup" /> },
  { path: '/login', element: <RoutePlaceholder title="Login" /> },
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Navigate to="/matches" replace /> },
      { path: '/matches', element: <RoutePlaceholder title="Matches" /> },
      { path: '/saved', element: <RoutePlaceholder title="Saved" /> },
      { path: '/pipeline', element: <RoutePlaceholder title="Pipeline" /> },
      { path: '/archive', element: <RoutePlaceholder title="Archive" /> },
      { path: '/runs', element: <RoutePlaceholder title="Runs" /> },
      { path: '/settings', element: <RoutePlaceholder title="Settings" /> },
      { path: '*', element: <Navigate to="/matches" replace /> },
    ],
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
