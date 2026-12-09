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
    <div style={{ background: "#050E1A", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ background: "linear-gradient(135deg, #00D2FF, #7B2FFF)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", fontSize: 28, fontWeight: 700, fontFamily: "'Space Grotesk', sans-serif" }}>· TooMuch</span>
    </div>
  );

  return user ? <App user={user} /> : <Auth />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode><Root /></StrictMode>
);