import { createRoot } from "react-dom/client"
import { MotionConfig } from "motion/react"
import "./index.css"
import { Overlay } from "./overlay"

createRoot(document.getElementById("root")!).render(<MotionConfig reducedMotion="user"><Overlay /></MotionConfig>)
