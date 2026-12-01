import { useEffect, useState } from "react";
import { connect } from "./feed.js";

export function Feed() {
  const [items] = useState<string[]>([]);
  useEffect(() => {
    const socket = connect();
    socket.send("hello");
  }, []);
  return <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}

export function CleanFeed() {
  const [items] = useState<string[]>([]);
  useEffect(() => {
    const socket = connect();
    socket.send("hello");
    return () => socket[Symbol.dispose]();
  }, []);
  return <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
