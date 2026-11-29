export interface AnalysisRequestTicket {
  id: number;
  signal: AbortSignal;
}

/** Owns the one browser analysis request whose events and result may still apply. */
export class AnalysisRequestGate {
  private sequence = 0;
  private controller: AbortController | null = null;

  begin(): AnalysisRequestTicket {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.sequence += 1;
    return { id: this.sequence, signal: controller.signal };
  }

  isCurrent(id: number): boolean {
    return this.controller !== null && id === this.sequence && !this.controller.signal.aborted;
  }

  apply(id: number, applier: () => void): boolean {
    if (!this.isCurrent(id)) return false;
    applier();
    return true;
  }

  cancel(id: number): void {
    if (this.controller === null || id !== this.sequence) return;
    const controller = this.controller;
    this.controller = null;
    controller.abort();
  }

  dispose(): void {
    if (this.controller === null) return;
    const controller = this.controller;
    this.controller = null;
    controller.abort();
  }
}
