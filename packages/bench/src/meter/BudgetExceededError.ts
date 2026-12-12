export class BudgetExceededError extends Error {
  constructor(
    readonly spent: number,
    readonly cap: number,
  ) {
    super(`budget stop: ${spent.toFixed(4)} USD spent of ${cap.toFixed(2)} USD`);
    this.name = "BudgetExceededError";
  }
}
