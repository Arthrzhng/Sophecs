"use client";

import dynamic from "next/dynamic";

/**
 * The corner chat, fetched as a chunk of its own. The root layout draws
 * this only on a PHILOSOPHY_CHAT build, and this is all of the chat that
 * the layout's own script carries, so a build without the flag does not
 * ship the widget on every page. Not rendered on the server: the button is
 * drawn by a hint only the browser has.
 */
const ChatWidget = dynamic(() => import("./ChatWidget").then((m) => m.ChatWidget), { ssr: false });

export function ChatMount() {
  return <ChatWidget />;
}
