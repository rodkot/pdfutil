import pikepdf
from pydantic import BaseModel, Field

from . import Context, Output, ToolError, tool


class ProtectParams(BaseModel):
    user_password: str = Field(..., min_length=1, description="Password required to open the document")
    owner_password: str = Field(
        "", description="Password for changing permissions (defaults to the user password)"
    )
    allow_print: bool = True
    allow_copy: bool = True
    allow_edit: bool = False
    allow_annotate: bool = True


@tool("protect", "security", ProtectParams)
def protect(ctx: Context) -> list[Output]:
    p = ctx.params
    allow = pikepdf.Permissions(
        print_lowres=p.allow_print,
        print_highres=p.allow_print,
        extract=p.allow_copy,
        accessibility=True,
        modify_other=p.allow_edit,
        modify_assembly=p.allow_edit,
        modify_form=p.allow_edit or p.allow_annotate,
        modify_annotation=p.allow_annotate,
    )
    out = ctx.out(f"{ctx.stem()}-protected.pdf")
    with pikepdf.open(ctx.inputs[0]) as pdf:
        owner = p.owner_password or p.user_password
        pdf.save(out, encryption=pikepdf.Encryption(user=p.user_password, owner=owner, R=6, allow=allow))
    return [Output(out, out.name)]


class UnlockParams(BaseModel):
    password: str = Field("", description="Current password (may be empty for owner-only restrictions)")


@tool("unlock", "security", UnlockParams)
def unlock(ctx: Context) -> list[Output]:
    out = ctx.out(f"{ctx.stem()}-unlocked.pdf")
    try:
        with pikepdf.open(ctx.inputs[0], password=ctx.params.password) as pdf:
            pdf.save(out)  # При сохранении без параметра encryption шифрование снимается.
    except pikepdf.PasswordError as e:
        raise ToolError("Wrong password") from e
    return [Output(out, out.name)]
