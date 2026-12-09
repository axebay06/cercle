import { StrictMode, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";
import App from "./App";
import Auth from "./Auth";
import "./index.css";

function Root() {
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    return onAuthStateChanged(auth, u => setUser(u));
  }, []);

  if (user === undefined) return (
    <div style={{ background: "#F2F8FC", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ fontSize: 28, fontWeight: 700, fontFamily: "'Space Grotesk', sans-serif" }}><span style={{ color: "#031927" }}>· Too</span><span style={{ color: "#BA1200" }}>Much</span></span>
    </div>
  );

  return user ? <App user={user} /> : <Auth />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode><Root /></StrictMode>
);