import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { courseStore } from "@/lib/courseStore";
import { canAccessCourse } from "@/lib/access";
import { getDb } from "@/lib/firebase";
import { uniqueJoinCode } from "@/lib/joinCode";
import { serverError } from "@/lib/apiErrors";

export const dynamic = "force-dynamic";

/**
 * Gives the course a new NeXTBox join code. Made here, not in the browser, so it's random and no
 * other course has it: NeXTBox joins the first course that matches a code.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    const { id } = await params;
    const course = await courseStore.getById(id);
    if (!course) return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const courses = getDb().collection("courses");
    const joinCode = await uniqueJoinCode(async code => !(await courses.where("joinCode", "==", code).limit(1).get()).empty);
    const updated = await courseStore.update(id, { joinCode });
    return NextResponse.json(updated);
  } catch (err) {
    return serverError(err, "join code");
  }
}
