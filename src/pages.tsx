/** Every page of the site and its address. */

import { lazy, Suspense, type ReactNode } from "react";
import { Link, useRouteError, type RouteObject } from "react-router-dom";

import { Empty, Loading } from "./components/parts";
import { Shell } from "./components/Shell";
import { DaoLayout, DaoRoute, Members, Proposals, RulesPage, Treasury } from "./routes/Dao";
import Home from "./routes/Home";

const Create = lazy(() => import("./routes/Create"));
const NewProposal = lazy(() => import("./routes/NewProposal"));
const ProposalPage = lazy(() => import("./routes/Proposal"));

const page = (element: ReactNode) => <Suspense fallback={<div className="band page"><Loading height={120} /></div>}>{element}</Suspense>;

function Missing() {
  return <div className="band page"><Empty page title="This page does not exist" actions={<Link className="button compact" to="/">All DAOs</Link>} /></div>;
}

function Broken() {
  const error = useRouteError();
  console.error(error);
  return (
    <div className="band page">
      <Empty page title="This page could not be shown" actions={<button type="button" className="button compact" onClick={() => location.reload()}>Reload</button>}>
        Nothing was sent to the chain. Reload the page to try again.
      </Empty>
    </div>
  );
}

export const routes: RouteObject[] = [{
  element: <Shell />,
  children: [{
    errorElement: <Broken />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/create", element: page(<Create />) },
      {
        path: "/dao/:contract",
        element: <DaoRoute />,
        children: [
          { path: "propose", element: page(<NewProposal />) },
          { path: "proposals/:id", element: page(<ProposalPage />) },
          {
            element: <DaoLayout />,
            children: [
              { index: true, element: <Proposals /> },
              { path: "treasury", element: <Treasury /> },
              { path: "members", element: <Members /> },
              { path: "rules", element: <RulesPage /> }
            ]
          }
        ]
      },
      { path: "*", element: <Missing /> }
    ]
  }]
}];
