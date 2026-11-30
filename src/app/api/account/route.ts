import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { getCurrentUser, requireUser } from "@/lib/supabase";
import { deleteAccountData } from "@/lib/history";
import { createAppClient } from "@/lib/supabase";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Account status + self-service deletion. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to view your account.", undefined, NO_STORE);
  }
  return NextResponse.json(
    { id: user.id, email: user.email },
    { headers: NO_STORE },
  );
}

/** Delete account: history + tokens + auth user, then sign out. */
export async function DELETE() {
  const user = await requireUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to delete your account.", undefined, NO_STORE);
  }
  try {
    await deleteAccountData(user.id);
  } catch (err) {
    console.error("Account deletion failed:", err);
    return apiError(503, "STORAGE_UNAVAILABLE", "Account could not be deleted.", undefined, NO_STORE);
  }
  const supabase = await createAppClient();
  await supabase?.auth.signOut();
  return NextResponse.json({ deleted: true }, { headers: NO_STORE });
}
