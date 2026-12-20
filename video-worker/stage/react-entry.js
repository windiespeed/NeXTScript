// Bundled into stage/react-bundle.js by `npm run build`, so the preview runs React with no network.
import * as React from "react";
import * as ReactDOMClient from "react-dom/client";
import * as JSXRuntime from "react/jsx-runtime";
window.React = React;
window.ReactDOMClient = ReactDOMClient;
window.JSXRuntime = JSXRuntime;
