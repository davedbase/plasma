// The client side of the SSR-SPA baseline: every template lives here, so the
// comment tree renders in the browser from JSON and all of these components
// must ship to it in order to hydrate.
import { createRouter, defineRoute, intentPreload } from "@solidjs/router";
import { Loading } from "solid-js";
import Nav from "~/components/nav";
import Stories, { preload as preloadStories } from "~/routes/stories";
import Story, { preload as preloadStory } from "~/routes/story";
import User, { preload as preloadUser } from "~/routes/user";
import "./app.css";

// Explicit route tree rather than the file routes a metaframework provides:
// this example is plain Vite. The feed is an optional param the filter
// limits to the five feed names.
// `defineRoute` types each route's component and preload from its own `path`,
// so the `:id` routes read `params.id` as `string` rather than
// `string | undefined`.
// `intentPreload` is the hover, focus, and touch preload. Link preloading is
// opt-in as of router 2.0.0-next.38.
const Router = createRouter({
  preloadLinks: intentPreload(),
  routes: [
    defineRoute({
      path: "/:type?",
      matchFilters: { type: ["top", "new", "show", "ask", "job"] },
      component: Stories,
      preload: preloadStories
    }),
    defineRoute({ path: "/stories/:id", component: Story, preload: preloadStory }),
    defineRoute({ path: "/users/:id", component: User, preload: preloadUser })
  ]
});

export default function App() {
  return (
    <Router>
      {props => (
        <>
          <Nav />
          <div class="page">
            <Loading fallback={<div class="news-list-nav">Loading...</div>}>
              {props.children}
            </Loading>
          </div>
        </>
      )}
    </Router>
  );
}
