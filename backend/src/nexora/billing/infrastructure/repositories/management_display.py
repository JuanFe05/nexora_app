"""One SQL display rule for Radicador projection and filtering (never stored)."""
from sqlalchemy import String, case, cast, func, select

from nexora.billing.infrastructure.persistence.models import AdmissionModel, ReturnModel

# Exact characters recognized by Python str.strip(), independent of PostgreSQL locale.
PYTHON_WHITESPACE = ''.join(chr(c) for c in (
    *range(9, 14), *range(28, 33), 133, 160, 5760, *range(8192, 8203),
    8232, 8233, 8239, 8287, 12288,
))


def display_code(stored, invoice, source, cycle, transaction: bool):
    """SQL CODE with return > transaction/source > stored/invoice precedence."""
    invoiced = func.length(func.btrim(cast(invoice, String), PYTHON_WHITESPACE)) > 0
    normalized = func.upper(func.btrim(cast(source, String), PYTHON_WHITESPACE))
    rules = [
        (cycle.in_(['PENDIENTE', 'EN_GESTION']), 'DEVUELTO'),
        (cycle == 'REENVIADA', 'PENDIENTE_REVISION'),
        (cycle.in_(['ACEPTADA', 'REEMPLAZADA', 'CANCELADA']), 'ENTREGADO'),
        (cycle == 'PENDIENTE_REVISION', 'PENDIENTE_DEVOLUCION'),
    ]
    if transaction:
        rules.extend([(invoiced, 'ENTREGADO'), (normalized == 'ANULADO', 'ANULADO'),
                      (normalized == 'CERRADO', 'PENDIENTE')])
    else:
        rules.append((normalized == 'CERRADO', 'NO_FACTURABLE'))
    rules.append((stored.in_(['PENDIENTE', 'ENTREGADO']) & invoiced, 'ENTREGADO'))
    return case(*rules, else_=stored)


def latest_return(model):
    """One lateral row: cancelled newest cycles mask older approved cycles."""
    return (
        select(case(
            (ReturnModel.review_status == 'CANCELADA', 'CANCELADA'),
            (ReturnModel.review_status == 'APROBADA', ReturnModel.status),
            (ReturnModel.review_status == 'PENDIENTE_REVISION', 'PENDIENTE_REVISION'),
            else_=None,
        ).label('status'))
        .where(ReturnModel.record_type == ('ADMISION' if model is AdmissionModel else 'TRANSACCION'),
               ReturnModel.record_id == model.id)
        .order_by(ReturnModel.cycle.desc()).limit(1).correlate(model).lateral('latest_return')
    )
