import { lazy, useState, type ComponentType } from 'react';

function lazyPage(load: () => Promise<ComponentType>) {
  let Loaded: ComponentType | undefined;
  const preload = () => load().then((page) => (Loaded = page));
  // After a new release the old code files are gone; reloading fetches the new ones.
  const Lazy = lazy(() => preload().then((page) => ({ default: page }), () => {
    location.reload();
    return new Promise<never>(() => {});
  }));
  // Chosen once per visit of the page, so it is not remounted when its code arrives.
  const Page = () => {
    const [Component] = useState(() => Loaded ?? Lazy);
    return <Component />;
  };
  return { Page, preload };
}

const stock = lazyPage(() => import('./Stock').then((module) => module.Stock));
const portfolio = lazyPage(() => import('./Portfolio').then((module) => module.Portfolio));
const screener = lazyPage(() => import('./Screener').then((module) => module.Screener));
const about = lazyPage(() => import('./About').then((module) => module.About));

export const { Page: Stock, preload: loadStock } = stock;
export const { Page: Portfolio, preload: loadPortfolio } = portfolio;
export const { Page: Screener, preload: loadScreener } = screener;
export const { Page: About } = about;

export function loadPage(pathname: string): Promise<unknown> {
  if (pathname.startsWith('/stock/')) return loadStock();
  const page = { '/portfolio': portfolio, '/screener': screener, '/about': about }[pathname];
  return page ? page.preload() : Promise.resolve();
}
