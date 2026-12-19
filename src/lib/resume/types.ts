/** Text extracted from one uploaded resume, for any supported format. */
export type ExtractedResume = {
  text: string;
  /** Page count when the format has pages, otherwise 0. */
  pageCount: number;
};
