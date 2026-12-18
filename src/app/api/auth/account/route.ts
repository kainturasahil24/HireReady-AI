import { handleAccountDeletion } from "@/lib/server/account";

/** DELETE /api/auth/account – permanently delete the signed-in account. */
export async function DELETE(request: Request) {
  return handleAccountDeletion(request);
}
