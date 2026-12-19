import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";
import { listUploadedResumes } from "@/lib/server/resumes";

/** List the signed-in user's uploaded PDF or DOCX resumes for the Job Matcher. */
export async function GET() {
  // GET routes that read the session cookie must opt into dynamic rendering.
  await connection();
  try {
    const user = await requireUser();
    const resumes = await listUploadedResumes(user.id);
    return jsonOk(resumes);
  } catch (error) {
    return handleRouteError(error);
  }
}
