/** Answers to long searches by their question. A worker looks for them ahead of time, so that nobody has to wait once they are needed. */
export type Answers = [question: string, answer: unknown][];

export class Memo {
  private readonly known = new Map<string, unknown>();

  /** What is handed out is shared with everybody who asks again, so nobody may change it. */
  ask<T>(question: string, search: () => T): T {
    if (this.known.has(question)) return this.known.get(question) as T;
    // Old ones are of no use any more: the ball never comes back to the same place.
    if (this.known.size > 300) this.known.clear();
    const answer = search();
    this.known.set(question, answer);
    return answer;
  }

  learn(answers: Answers): void {
    for (const [question, answer] of answers) this.known.set(question, answer);
  }

  /** Hands over everything and forgets it. */
  take(): Answers {
    const all = [...this.known];
    this.known.clear();
    return all;
  }
}
