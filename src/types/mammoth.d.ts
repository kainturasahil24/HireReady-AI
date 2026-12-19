declare module "mammoth" {
  export type MammothMessage = {
    type: string;
    message: string;
  };

  export type MammothResult = {
    value: string;
    messages: MammothMessage[];
  };

  const mammoth: {
    extractRawText(input: { buffer: Buffer }): Promise<MammothResult>;
  };

  export default mammoth;
}
