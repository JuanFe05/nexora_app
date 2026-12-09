"""Plantillas SQL de solo lectura de la sincronización de facturación.

Copia íntegra de Admisiones_Nexora.sql y Transacciones_Nexora.sql, incluida en el
paquete (igual que las consultas de estadística). `sql_loader` enlaza las fechas.
"""

# ruff: noqa: E501 -- SQL original conservado para permitir auditoria por diff.

ADMISIONES_SQL = r"""
-- PARAMETROS: cambiar fechas (ambas inclusivas)
DECLARE @fcha_inicio DATE = '20261201';
DECLARE @fcha_fin    DATE = '20261203';
DECLARE @fcha_tope   DATE = DATEADD(DAY, 1, @fcha_fin); -- límite exclusivo interno

WITH cte_det AS (
    -- Servicios y suministros activos, con su transacción (factura) y valor
    SELECT
        asd.unco_admsn_emprss_pnts_atncn,
        asd.unco_trnsccn,
        CAST(asd.cntdd * asd.vlr_untro AS DECIMAL(18, 3)) AS vlr
    FROM tbAdmisionesServiciosDetalle asd WITH (NOLOCK)
    WHERE asd.estdo = 1
      AND asd.psr = 1
    UNION ALL
    SELECT
        smd.unco_admsn_emprss_pnts_atncn,
        smd.unco_trnsccn,
        CAST(smd.cntdd * smd.vlr_untro AS DECIMAL(18, 3))
    FROM tbAdmisionesSuministrosDetalle smd WITH (NOLOCK)
    WHERE smd.estdo = 1
      AND smd.psr = 1
),
cte_adm AS (
    -- Valor total por admisión-empresa
    SELECT
        ae.unco_admsns,
        ae.unco       AS unco_admsn_emprsa,
        ae.unco_emprsa,
        SUM(ISNULL(det.vlr, 0)) AS vlr_ttl
    FROM tbAdmisiones a WITH (NOLOCK)
    JOIN tbAdmisionesEmpresas ae WITH (NOLOCK)
        ON ae.unco_admsns = a.unco
    JOIN tbAdmisionesEmpresasPuntosAtencion aep WITH (NOLOCK)
        ON aep.unco_admsns_emprss = ae.unco
    JOIN cte_det det
        ON det.unco_admsn_emprss_pnts_atncn = aep.unco
    WHERE a.fcha_admsn >= @fcha_inicio
      AND a.fcha_admsn <  @fcha_tope
      AND ae.unco_emprsa IS NOT NULL
      AND EXISTS (
            -- Solo la empresa asociada al procedimiento 890701
            SELECT 1
            FROM tbAdmisionesServiciosDetalle asd7 WITH (NOLOCK)
            WHERE asd7.unco_admsn_emprss_pnts_atncn = aep.unco
              AND asd7.estdo = 1
              AND asd7.psr = 1
              AND asd7.unco_prcdmnto IS NOT NULL
              AND LTRIM(RTRIM(dbo.fnobtenerDefinicionProcedimento(ae.unco_emprsa, asd7.unco_prcdmnto, 1))) = '890701'
      )
    GROUP BY ae.unco_admsns, ae.unco, ae.unco_emprsa
)

SELECT
    adm.unco                                                                            AS unco,
    ISNULL(adm.cnsctvo_admsns, 0)                                                       AS cnsctvo_admsn,
    CONVERT(VARCHAR(19), adm.fcha_admsn, 120)                                           AS fcha_admsn,
    ISNULL(fct.nmro_fctra, '')                                                          AS nmro_fctra,

    emp.unco                                                                            AS unco_emprsa,
    emp.unco_tpo_emprsa                                                                 AS unco_tpo_emprsa,
    LTRIM(RTRIM(ISNULL(te.dscrpcn, '')))                                                AS dscrpcn_tpo_emprsa,
    LTRIM(RTRIM(CAST(emp.nro_idntfccn AS VARCHAR(30))))                                 AS nro_idntfccn_emprsa,
    LTRIM(RTRIM(ISNULL(emp.dscrpcn_crta, '')))                                          AS dscrpcn_crta_emprsa,

    af.unco                                                                             AS unco_afldo,
    td.unco                                                                             AS unco_tpo_dcmnto,
    LTRIM(RTRIM(ISNULL(td.cdgo, '')))                                                   AS cdgo_tpo_dcmnto,
    LTRIM(RTRIM(ISNULL(td.dscrpcn, '')))                                                AS dscrpcn_tpo_dcmnto,
    LTRIM(RTRIM(CAST(af.nmro_idntfccn AS VARCHAR(30))))                                 AS nmro_idntfccn,
    LTRIM(RTRIM(af.prmr_nmbre))                                                         AS prmr_nmbre,
    LTRIM(RTRIM(af.sgndo_nmbre))                                                        AS sgndo_nmbre,
    LTRIM(RTRIM(af.prmr_aplldo))                                                        AS prmr_aplldo,
    LTRIM(RTRIM(af.sgndo_aplldo))                                                       AS sgndo_aplldo,
    CONVERT(VARCHAR(10), af.fcha_ncmnto, 23)                                            AS fcha_ncmnto,
    sx.unco                                                                             AS unco_sxo,
    LTRIM(RTRIM(ISNULL(sx.cdgo, '')))                                                   AS cdgo_sexo,
    LTRIM(RTRIM(ISNULL(sx.dscrpcn, '')))                                                AS dscrpcn_sexo,
    LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(af.tlfno)), ''), adm.tlfno_afldo, '')))     AS tlfno,

    ISNULL(CAST(ca.vlr_ttl AS BIGINT), 0)                                               AS vlr_ttl,
    era.unco                                                                            AS unco_estdo_rgstro,
    ISNULL(LTRIM(RTRIM(era.cdgo)), '')                                                  AS cod_estdo_admsn,
    ISNULL(LTRIM(RTRIM(era.dscrpcn)), '')                                               AS estdo_admsn

FROM cte_adm ca
JOIN tbAdmisiones adm WITH (NOLOCK)
    ON adm.unco = ca.unco_admsns
JOIN tbEmpresas emp WITH (NOLOCK)
    ON emp.unco = ca.unco_emprsa
LEFT JOIN tbTipoEmpresa te WITH (NOLOCK)
    ON te.unco = emp.unco_tpo_emprsa
LEFT JOIN tbAfiliados af WITH (NOLOCK)
    ON af.unco = adm.unco_afldo
LEFT JOIN tbTiposDocumentos td WITH (NOLOCK)
    ON td.unco = af.unco_tpo_idntfccn
LEFT JOIN tbSexos sx WITH (NOLOCK)
    ON sx.unco = adm.unco_sxo
LEFT JOIN tbEstadosRegistros era WITH (NOLOCK)
    ON era.unco = adm.unco_estdo_rgstro
OUTER APPLY (
    -- Facturas FE01 / SF de la admisión-empresa; vacío si no tiene
    SELECT STRING_AGG(f.nmro_fctra, ', ') AS nmro_fctra
    FROM (
        SELECT DISTINCT LTRIM(RTRIM(pl.prfjo)) + '-' + CAST(t.cnsctvo_dcto AS VARCHAR(20)) AS nmro_fctra
        FROM tbAdmisionesEmpresasPuntosAtencion aep2 WITH (NOLOCK)
        JOIN cte_det d2
            ON d2.unco_admsn_emprss_pnts_atncn = aep2.unco
        JOIN tbTransacciones t WITH (NOLOCK)
            ON t.unco = d2.unco_trnsccn
        JOIN tbParametrosLey pl WITH (NOLOCK)
            ON pl.unco = t.Unco_prmts_ley
        WHERE aep2.unco_admsns_emprss = ca.unco_admsn_emprsa
          AND LTRIM(RTRIM(pl.prfjo)) IN ('FE01', 'SF')
    ) f
) fct

ORDER BY adm.fcha_admsn, adm.cnsctvo_admsns
OPTION (RECOMPILE);
"""

TRANSACCIONES_SQL = r"""
-- PARAMETROS: cambiar fechas (ambas inclusivas)
DECLARE @fcha_inicio DATE = '20261201';
DECLARE @fcha_fin    DATE = '20261203';
DECLARE @fcha_tope   DATE = DATEADD(DAY, 1, @fcha_fin); -- límite exclusivo interno

WITH cte_trn AS (
    -- Transacciones (tpo_dcto = 'T') del periodo
    SELECT
        t.unco AS unco_trnsccn,
        ae.unco_emprsa
    FROM tbTransacciones t WITH (NOLOCK)
    JOIN tbAfiliadosEmpresas ae WITH (NOLOCK)
        ON ae.unco = t.Unco_afldo_emprsa
    WHERE t.fcha_dcto >= @fcha_inicio
      AND t.fcha_dcto <  @fcha_tope
      AND t.tpo_dcto = 'T'
      AND ae.unco_emprsa IS NOT NULL
      AND ae.unco_emprsa NOT IN (244, 245, 1)
)

SELECT
    t.unco                                                                              AS unco,
    CONVERT(VARCHAR(19), t.fcha_dcto, 120)                                              AS fcha_dcto,
    NULLIF(LTRIM(RTRIM(CAST(t.cnsctvo_dcto AS VARCHAR(20)))), '')                       AS nmro_trnsccn,
    ISNULL(fagr.nmro_fctra_agrpda, '')                                                  AS cnsctvo_fctra_agrpda,

    emp.unco                                                                            AS unco_emprsa,
    emp.unco_tpo_emprsa                                                                 AS unco_tpo_emprsa,
    LTRIM(RTRIM(ISNULL(te.dscrpcn, '')))                                                AS dscrpcn_tpo_emprsa,
    LTRIM(RTRIM(CAST(emp.nro_idntfccn AS VARCHAR(30))))                                 AS nro_idntfccn_emprsa,
    LTRIM(RTRIM(ISNULL(emp.dscrpcn_crta, '')))                                          AS dscrpcn_crta_emprsa,

    afl.unco                                                                            AS unco_afldo,
    td.unco                                                                             AS unco_tpo_dcmnto,
    LTRIM(RTRIM(ISNULL(td.cdgo, '')))                                                   AS cdgo_tpo_dcmnto,
    LTRIM(RTRIM(ISNULL(td.dscrpcn, '')))                                                AS dscrpcn_tpo_dcmnto,
    LTRIM(RTRIM(CAST(t.nmro_idntfccn AS VARCHAR(30))))                                  AS nmro_idntfccn,
    LTRIM(RTRIM(t.prmr_nmbre))                                                          AS prmr_nmbre,
    LTRIM(RTRIM(t.sgndo_nmbre))                                                         AS sgndo_nmbre,
    LTRIM(RTRIM(t.prmr_aplldo))                                                         AS prmr_aplldo,
    LTRIM(RTRIM(t.sgndo_aplldo))                                                        AS sgndo_aplldo,
    CONVERT(VARCHAR(10), afl.fcha_ncmnto, 23)                                           AS fcha_ncmnto,
    sx.unco                                                                             AS unco_sxo,
    LTRIM(RTRIM(ISNULL(sx.cdgo, '')))                                                   AS cdgo_sexo,
    LTRIM(RTRIM(ISNULL(sx.dscrpcn, '')))                                                AS dscrpcn_sexo,
    LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(t.tlfno_afldo)), ''), afl.tlfno, '')))      AS tlfno,

    ISNULL(CAST(v.vlr_ttl AS BIGINT), 0)                                                AS vlr_ttl,
    ISNULL(CAST(t.vlr_pgo AS BIGINT), 0)                                                AS vlr_lqdd_pcnte,
    ISNULL(CAST(v.vlr_ttl AS BIGINT), 0) - ISNULL(CAST(t.vlr_pgo AS BIGINT), 0)         AS vlr_crgo_entdd,
    er.unco                                                                             AS unco_estdo_rgstro,
    ISNULL(LTRIM(RTRIM(er.cdgo)), '')                                                   AS cod_estdo_trnsccn,
    ISNULL(LTRIM(RTRIM(er.dscrpcn)), '')                                                AS estdo_trnsccn

FROM cte_trn ct
JOIN tbTransacciones t WITH (NOLOCK)
    ON t.unco = ct.unco_trnsccn
JOIN tbEmpresas emp WITH (NOLOCK)
    ON emp.unco = ct.unco_emprsa
JOIN tbAfiliadosEmpresas ae WITH (NOLOCK)
    ON ae.unco = t.Unco_afldo_emprsa
LEFT JOIN tbTipoEmpresa te WITH (NOLOCK)
    ON te.unco = emp.unco_tpo_emprsa
LEFT JOIN tbAfiliados afl WITH (NOLOCK)
    ON afl.unco = ae.unco_afldo
LEFT JOIN tbTiposDocumentos td WITH (NOLOCK)
    ON td.unco = t.unco_tpo_idntfccn
LEFT JOIN tbSexos sx WITH (NOLOCK)
    ON sx.unco = t.unco_sxo
LEFT JOIN tbEstadosRegistros er WITH (NOLOCK)
    ON er.unco = t.unco_estdo_rgstro
OUTER APPLY (
    -- Valor total de servicios y suministros de la transacción
    SELECT SUM(z.vlr) AS vlr_ttl
    FROM (
        SELECT CAST(ts.cntdd * ts.vlr_untro AS DECIMAL(18, 3)) AS vlr
        FROM tbTransaccionesServicios ts WITH (NOLOCK)
        WHERE ts.unco_trnsccn = t.unco
        UNION ALL
        SELECT CAST(tsu.cntdd * tsu.vlr_untro AS DECIMAL(18, 3))
        FROM tbTransaccionesSuministros tsu WITH (NOLOCK)
        WHERE tsu.unco_trnsccn = t.unco
    ) z
) v
OUTER APPLY (
    -- Factura agrupada de la transacción, con el prefijo de su propia parametrización de ley
    SELECT TOP 1
        CASE WHEN NULLIF(LTRIM(RTRIM(plf.prfjo)), '') IS NULL
             THEN CAST(fa.cnsctvo_fctrcn AS VARCHAR(20))
             ELSE LTRIM(RTRIM(plf.prfjo)) + '-' + CAST(fa.cnsctvo_fctrcn AS VARCHAR(20)) END AS nmro_fctra_agrpda
    FROM tbTransaccionesFacturasAgrupadas tfa WITH (NOLOCK)
    JOIN tbFacturasAgrupadas fa WITH (NOLOCK) ON fa.unco = tfa.unco_fctra_agrpda
    LEFT JOIN tbParametrosLey plf WITH (NOLOCK) ON plf.unco = fa.Unco_prmts_ley
    WHERE tfa.unco_trnsccn = t.unco
    ORDER BY fa.cnsctvo_fctrcn DESC
) fagr

ORDER BY t.fcha_dcto, t.cnsctvo_dcto
OPTION (RECOMPILE);
"""
