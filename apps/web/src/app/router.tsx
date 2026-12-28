import { RouterProvider, createBrowserRouter } from 'react-router';
import { appRoutes } from './routes.js';

const router = createBrowserRouter(appRoutes);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
