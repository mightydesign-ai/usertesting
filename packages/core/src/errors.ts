/** An error whose message is safe to show to the user who sent the input. */
export class ValidationError extends Error {
  override name = "ValidationError";
}
