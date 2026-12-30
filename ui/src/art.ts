// Every picture of SkySurfing's world, in one place. Drawn with Gemini, then redrawn as vectors in native/brand.
import logo from "../../native/brand/icon.svg?url"
import mascot from "../../native/brand/mascot.svg?url"

export const LOGO: string = logo
export const MASCOT: string = mascot // without its dot: surfer.tsx draws and moves it
// The dot's middle and radius, as parts of the picture. test/skysurfing-design.test.ts checks them against logo.svg.
export const DOT = { x: 0.547, y: 0.373, r: 0.0317 }
