/** A timer that also runs in the background, where JavaScript's own stand still. Answers what calls it off. */
import Player from "../modules/media3-player";

export function after(ms: number, then: () => void): () => void {
  let off = false;
  void Player.wait(ms).then(() => {
    if (!off) then();
  });
  return () => {
    off = true;
  };
}
