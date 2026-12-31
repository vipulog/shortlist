import { RouterProvider, createBrowserRouter, createHashRouter } from 'react-router';
import { isDemo } from './mode.js';
import { appRoutes } from './routes.js';

const router = isDemo ? createHashRouter(appRoutes) : createBrowserRouter(appRoutes);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
