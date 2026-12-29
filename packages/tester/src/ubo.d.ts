declare module '@gorhill/ubo-core' {
  export class StaticNetFilteringEngine {
    static create(): Promise<StaticNetFilteringEngine>;
    useLists(lists: { raw: string }[]): Promise<void>;
    matchRequest(details: { originURL: string; url: string; type: string }): 0 | 1 | 2;
    toLogData(): { raw: string } | undefined;
  }
}
