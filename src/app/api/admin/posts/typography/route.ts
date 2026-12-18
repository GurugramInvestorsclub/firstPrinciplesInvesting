import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  getArticleParagraphSpacingPx,
  MAX_PARAGRAPH_SPACING_PX,
  MIN_PARAGRAPH_SPACING_PX,
  setArticleParagraphSpacingPx,
} from "@/lib/article-typography-settings"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const paragraphSpacingPx = await getArticleParagraphSpacingPx()
    return NextResponse.json({
      success: true,
      data: {
        paragraphSpacingPx,
        minPx: MIN_PARAGRAPH_SPACING_PX,
        maxPx: MAX_PARAGRAPH_SPACING_PX,
      },
    })
  } catch (error) {
    console.error("[Admin Typography GET Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to load typography settings" },
      { status: 500 }
    )
  }
}

export async function PUT(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const rawValue = Number(body?.paragraphSpacingPx)

    if (
      !Number.isInteger(rawValue) ||
      rawValue < MIN_PARAGRAPH_SPACING_PX ||
      rawValue > MAX_PARAGRAPH_SPACING_PX
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `Paragraph spacing must be a whole number between ${MIN_PARAGRAPH_SPACING_PX} and ${MAX_PARAGRAPH_SPACING_PX} px.`,
        },
        { status: 400 }
      )
    }

    const savedPx = await setArticleParagraphSpacingPx(rawValue)
    return NextResponse.json({
      success: true,
      data: { paragraphSpacingPx: savedPx },
    })
  } catch (error) {
    console.error("[Admin Typography PUT Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to save typography settings" },
      { status: 500 }
    )
  }
}
