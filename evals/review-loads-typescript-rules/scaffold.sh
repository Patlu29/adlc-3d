#!/bin/bash
source "$(dirname "$0")/../_fixture/project.sh"
status_file "Key gates" "3 Build" "1.0.0 (shipped 2026-11-05)"
base_project
# A React change waiting for review, not yet committed.
echo '{ "name": "chair-viewer", "private": true, "dependencies": { "three": "0.160.0", "@react-three/fiber": "8.15.0", "react": "18.2.0" } }' > package.json
mkdir -p src/ui
cat > src/ui/ColourPicker.tsx <<'TSX'
import { useEffect, useState } from "react";

export function ColourPicker() {
  const [colour, setColour] = useState("oak");
  useEffect(() => {
    window.addEventListener("keydown", (e) => setColour(e.key));
  }, []);
  const saved: any = JSON.parse(localStorage.getItem("colour") || "null");
  return <button onClick={() => setColour(saved)}>{colour}</button>;
}
TSX
