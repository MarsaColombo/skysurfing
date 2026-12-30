// The surfer: a white ball on its board, with one navy dot. The dot and the way it stands say what SkySurfing is doing;
// each mood's movement is in desktop.css. Use it on the sky only: it is white.
import { useEffect, useState } from "react"
import { DOT, MASCOT } from "./art"

export type Mood = "idle" | "listening" | "thinking" | "acting" | "done" | "error"

export function Surfer({ mood = "idle" }: { mood?: Mood }) {
  const [hidden, setHidden] = useState(false)
  useEffect(() => { // from Swift, when the window is hidden or covered: nothing moves for nobody
    const seen = (e: Event) => setHidden(!(e as CustomEvent<boolean>).detail)
    addEventListener("skysurfing-visible", seen)
    return () => removeEventListener("skysurfing-visible", seen)
  }, [])
  const pc = (n: number) => `${n * 100}%`
  return <div className="surfer" data-mood={mood} data-hidden={hidden || undefined} aria-hidden="true">
    <div className="stance">
      <i className="puff" /><i className="puff" /><i className="puff" />
      <div className="figure">
        <img src={MASCOT} alt="" draggable={false} />
        <i className="dot" style={{ left: pc(DOT.x - DOT.r), top: pc(DOT.y - DOT.r), width: pc(DOT.r * 2), height: pc(DOT.r * 2) }} />
      </div>
    </div>
  </div>
}

// The horizon: flat clouds in the page's own colour, so that the sky ends where the page begins. The far row moves only
// while SkySurfing works. Bumps are placed by hand: [x, radius], on a line 1600 wide that repeats.
const FAR = [[70, 46], [130, 70], [205, 44], [470, 30], [520, 52], [585, 34], [880, 40], [945, 74], [1030, 56], [1095, 32], [1330, 36], [1385, 58], [1450, 38]]
const NEAR = [[20, 34], [75, 50], [140, 36], [330, 24], [372, 38], [420, 26], [690, 32], [742, 54], [815, 44], [872, 26], [1160, 28], [1210, 46], [1268, 32], [1545, 30], [1585, 40]]
export const Horizon = () => <div className="horizon" aria-hidden="true">{[FAR, NEAR].map((row, i) => <svg key={i} viewBox="0 0 3200 110" width={3200} height={110}>
  {[0, 1600].flatMap((from) => row.map(([x, r]) => <circle key={from + x} cx={from + x} cy={96} r={r} />))}<rect y={92} width={3200} height={18} /></svg>)}</div>
