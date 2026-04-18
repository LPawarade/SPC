-- ============================================================
-- SPC Offline Database Setup Script
-- สร้าง Tables, Stored Procedures, และ Sample Data
-- สำหรับ FDB_Master (Spec) และ FDB_QC (Data)
-- ============================================================
-- วิธีใช้: รัน script นี้ใน SSMS ทั้งหมดในครั้งเดียว
-- ============================================================

PRINT '============================================================'
PRINT '  SPC OFFLINE DB SETUP — START'
PRINT '  ' + CONVERT(VARCHAR, GETDATE(), 120)
PRINT '============================================================'

-- ************************************************************
-- PART 1: FDB_Master — Spec Tables & SPs
-- ************************************************************
USE [FDB_Master]
GO

PRINT ''
PRINT '-- PART 1: FDB_Master --'
GO

-- ─── 1.1 DROP EXISTING SPs ───────────────────────────────────
IF OBJECT_ID('dbo.sp_Spec_SPC_Offline', 'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_Spec_SPC_Offline
GO

IF OBJECT_ID('dbo.sp_Spec_SPC_Offline_Config_Update', 'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_Spec_SPC_Offline_Config_Update
GO

PRINT '  Dropped existing SPs (if any)'
GO

-- ─── 1.2 DROP ALL FK CONSTRAINTS referencing these tables ────
-- Drop ALL foreign keys that reference OfflineType, OfflineModel, OfflineSpecConfig
DECLARE @sql NVARCHAR(MAX) = N''

SELECT @sql = @sql + N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))
    + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id))
    + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' + CHAR(13)
FROM sys.foreign_keys
WHERE referenced_object_id IN (
    OBJECT_ID('dbo.OfflineType'),
    OBJECT_ID('dbo.OfflineModel'),
    OBJECT_ID('dbo.OfflineSpecConfig'),
    OBJECT_ID('dbo.OfflineSpecConfig_Log')
)

IF LEN(@sql) > 0
BEGIN
    PRINT '  Dropping FK constraints...'
    EXEC sp_executesql @sql
END

-- Also drop FKs FROM these tables (outgoing FKs)
SET @sql = N''
SELECT @sql = @sql + N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))
    + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id))
    + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' + CHAR(13)
FROM sys.foreign_keys
WHERE parent_object_id IN (
    OBJECT_ID('dbo.OfflineType'),
    OBJECT_ID('dbo.OfflineModel'),
    OBJECT_ID('dbo.OfflineSpecConfig'),
    OBJECT_ID('dbo.OfflineSpecConfig_Log')
)

IF LEN(@sql) > 0
BEGIN
    PRINT '  Dropping outgoing FK constraints...'
    EXEC sp_executesql @sql
END
GO

-- ─── 1.3 DROP TABLES (child → parent order) ─────────────────
IF OBJECT_ID('dbo.OfflineSpecConfig_Log', 'U') IS NOT NULL
    DROP TABLE dbo.OfflineSpecConfig_Log
GO

IF OBJECT_ID('dbo.OfflineSpecConfig', 'U') IS NOT NULL
    DROP TABLE dbo.OfflineSpecConfig
GO

IF OBJECT_ID('dbo.OfflineModel', 'U') IS NOT NULL
    DROP TABLE dbo.OfflineModel
GO

IF OBJECT_ID('dbo.OfflineType', 'U') IS NOT NULL
    DROP TABLE dbo.OfflineType
GO

PRINT '  Dropped existing tables (if any)'
GO

-- ─── 1.4 CREATE TABLES ──────────────────────────────────────

CREATE TABLE dbo.OfflineType (
    ID    INT IDENTITY(1,1) PRIMARY KEY,
    [Type]  NVARCHAR(50) NOT NULL
)
GO

CREATE TABLE dbo.OfflineModel (
    ID            INT IDENTITY(1,1) PRIMARY KEY,
    ModelTypeID   INT NOT NULL,
    ModelCoreID   INT NOT NULL,
    FullModelName NVARCHAR(100) NOT NULL
)
GO

CREATE TABLE dbo.OfflineSpecConfig (
    ID          INT IDENTITY(1,1) PRIMARY KEY,
    ProcessName NVARCHAR(50)  NOT NULL,
    Machine     NVARCHAR(100) NOT NULL,
    ModelCoreID INT           NULL,
    [Max]       DECIMAL(10,4) NOT NULL,
    [Min]       DECIMAL(10,4) NOT NULL,
    UCL         DECIMAL(10,4) NULL,
    CL          DECIMAL(10,4) NULL,
    LCL         DECIMAL(10,4) NULL,
    [I-Max]     DECIMAL(10,4) NULL,
    [I-Min]     DECIMAL(10,4) NULL,
    [MR-Max]    DECIMAL(10,4) NULL,
    [MR-Min]    NVARCHAR(6)   NULL,
    Unit        NVARCHAR(10)  NULL,
    Frequency   NVARCHAR(100) NULL,
    UpdateDate  DATETIME2(0)  NULL,
    UpdateBy    INT           NULL
)
GO

CREATE TABLE dbo.OfflineSpecConfig_Log (
    ID              INT IDENTITY(1,1) PRIMARY KEY,
    SpecOfflineID   INT NOT NULL,
    OldMax          DECIMAL(10,4) NULL,
    NewMax          DECIMAL(10,4) NULL,
    OldMin          DECIMAL(10,4) NULL,
    NewMin          DECIMAL(10,4) NULL,
    OldUCL          DECIMAL(10,4) NULL,
    NewUCL          DECIMAL(10,4) NULL,
    OldCL           DECIMAL(10,4) NULL,
    NewCL           DECIMAL(10,4) NULL,
    OldLCL          DECIMAL(10,4) NULL,
    NewLCL          DECIMAL(10,4) NULL,
    [OldI-Max]      DECIMAL(10,4) NULL,
    [NewI-Max]      DECIMAL(10,4) NULL,
    [OldI-Min]      DECIMAL(10,4) NULL,
    [NewI-Min]      DECIMAL(10,4) NULL,
    [OldMR-Max]     DECIMAL(10,4) NULL,
    [NewMR-Max]     DECIMAL(10,4) NULL,
    [OldMR-Min]     NVARCHAR(6) NULL,
    [NewMR-Min]     NVARCHAR(6) NULL,
    Reason          NVARCHAR(MAX) NULL,
    UpdateDate      DATETIME2(0) NULL,
    UpdateBy        INT NULL
)
GO

PRINT '  Created tables: OfflineType, OfflineModel, OfflineSpecConfig, OfflineSpecConfig_Log'
GO

-- ─── 1.5 INSERT SAMPLE SPEC DATA ─────────────────────────────

PRINT '  Inserting sample spec data...'
GO

-- Types
INSERT INTO dbo.OfflineType ([Type]) VALUES
    (N'ALL'),
    (N'POM'),
    (N'ABS'),
    (N'PP')
GO

-- Models
INSERT INTO dbo.OfflineModel (ModelTypeID, ModelCoreID, FullModelName) VALUES
    (2, 101, N'SJ-100X'),
    (2, 102, N'SJ-200X'),
    (3, 201, N'MK-50A'),
    (3, 202, N'MK-70A'),
    (4, 301, N'PP-30W'),
    (1, 999, N'ALL')
GO

-- Oven specs (no UCL/CL/LCL)
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID, [Max], [Min], UCL, CL, LCL, [I-Max], [I-Min], [MR-Max], [MR-Min], Unit, Frequency)
VALUES
    (N'Oven', N'OVEN-01', 101, 85.000, 75.000, NULL, NULL, NULL, 83.000, 77.000, 6.000, N'0', N'°C', N'Every 4 hours'),
    (N'Oven', N'OVEN-02', 102, 90.000, 80.000, NULL, NULL, NULL, 88.000, 82.000, 6.000, N'0', N'°C', N'Every 4 hours'),
    (N'Oven', N'OVEN-03', 201, 95.000, 85.000, NULL, NULL, NULL, 93.000, 87.000, 6.000, N'0', N'°C', N'Every 4 hours'),
    (N'Oven', N'OVEN-04', 202, 100.000, 90.000, NULL, NULL, NULL, 98.000, 92.000, 6.000, N'0', N'°C', N'Every 4 hours')
GO

-- Frige specs (with UCL/CL/LCL)
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID, [Max], [Min], UCL, CL, LCL, [I-Max], [I-Min], [MR-Max], [MR-Min], Unit, Frequency)
VALUES
    (N'Frige', N'FRIGE-01', 101, -15.000, -25.000, -17.000, -20.000, -23.000, -16.000, -24.000, 5.000, N'0', N'°C', N'Every 2 hours'),
    (N'Frige', N'FRIGE-02', 102, -15.000, -25.000, -17.000, -20.000, -23.000, -16.000, -24.000, 5.000, N'0', N'°C', N'Every 2 hours'),
    (N'Frige', N'FRIGE-03', 201, -18.000, -28.000, -20.000, -23.000, -26.000, -19.000, -27.000, 5.000, N'0', N'°C', N'Every 2 hours'),
    (N'Frige', N'FRIGE-04', 301, -20.000, -30.000, -22.000, -25.000, -28.000, -21.000, -29.000, 5.000, N'0', N'°C', N'Every 2 hours')
GO

-- Weight specs (with UCL/CL/LCL, assigned to ModelCoreID=999 ALL)
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID, [Max], [Min], UCL, CL, LCL, [I-Max], [I-Min], [MR-Max], [MR-Min], Unit, Frequency)
VALUES
    (N'Weight', N'WM-01', 999, 52.000, 48.000, 51.500, 50.000, 48.500, 51.800, 48.200, 2.500, N'0', N'g', N'Every lot'),
    (N'Weight', N'WM-02', 999, 105.000, 95.000, 103.000, 100.000, 97.000, 104.000, 96.000, 5.000, N'0', N'g', N'Every lot'),
    (N'Weight', N'WM-03', 999, 210.000, 190.000, 207.000, 200.000, 193.000, 208.000, 192.000, 10.000, N'0', N'g', N'Every lot')
GO

-- Adh specs
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID, [Max], [Min], UCL, CL, LCL, [I-Max], [I-Min], [MR-Max], [MR-Min], Unit, Frequency)
VALUES
    (N'Adh', N'ADH-LINE1', 999, 3.500, 1.500, 3.200, 2.500, 1.800, 3.300, 1.700, 1.000, N'0', N'kgf', N'Every shift'),
    (N'Adh', N'ADH-LINE2', 999, 4.000, 2.000, 3.700, 3.000, 2.300, 3.800, 2.200, 1.200, N'0', N'kgf', N'Every shift')
GO

-- Oil specs
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID, [Max], [Min], UCL, CL, LCL, [I-Max], [I-Min], [MR-Max], [MR-Min], Unit, Frequency)
VALUES
    (N'Oil', N'OIL-MC01', 999, 0.800, 0.200, 0.700, 0.500, 0.300, 0.750, 0.250, 0.350, N'0', N'g', N'Every 2 hours'),
    (N'Oil', N'OIL-MC02', 999, 1.000, 0.300, 0.900, 0.650, 0.400, 0.950, 0.350, 0.400, N'0', N'g', N'Every 2 hours')
GO

PRINT '  Sample spec data inserted'
GO

-- ─── 1.6 CREATE SP: sp_Spec_SPC_Offline ──────────────────────
CREATE PROCEDURE dbo.sp_Spec_SPC_Offline
    @Process NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON

    -- [0] Types
    SELECT ID, [Type] FROM dbo.OfflineType ORDER BY ID

    -- [1] Models
    SELECT ModelTypeID, ModelCoreID, FullModelName
    FROM dbo.OfflineModel
    ORDER BY ModelTypeID, FullModelName

    -- [2] Machines
    SELECT s.ID, s.ProcessName, s.Machine
    FROM dbo.OfflineSpecConfig s
    WHERE s.ProcessName = @Process
    ORDER BY s.ID

    -- [3] Spec (all rows for this process)
    SELECT
        s.ID, s.ProcessName,
        s.[Max], s.[Min], s.UCL, s.CL, s.LCL,
        s.[I-Max], s.[I-Min], s.[MR-Max], TRY_CAST(s.[MR-Min] AS DECIMAL(6,3)) AS [MR-Min],
        s.Unit, s.Frequency
    FROM dbo.OfflineSpecConfig s
    WHERE s.ProcessName = @Process
    ORDER BY s.ID

    -- [4] Specs (full list with Type and Model info)
    SELECT
        s.ID,
        ISNULL(t.[Type], N'ALL') AS [Type],
        ISNULL(m.FullModelName, N'ALL') AS ModelCoreName,
        s.ProcessName, s.Machine,
        s.[Max], s.[Min], s.UCL, s.CL, s.LCL,
        s.[I-Max], s.[I-Min], s.[MR-Max], TRY_CAST(s.[MR-Min] AS DECIMAL(6,3)) AS [MR-Min],
        s.Unit, s.Frequency
    FROM dbo.OfflineSpecConfig s
    LEFT JOIN dbo.OfflineModel m ON s.ModelCoreID = m.ModelCoreID
    LEFT JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
    WHERE s.ProcessName = @Process
    ORDER BY s.ID
END
GO

PRINT '  Created SP: sp_Spec_SPC_Offline'
GO

-- ─── 1.7 CREATE SP: sp_Spec_SPC_Offline_Config_Update ────────
CREATE PROCEDURE dbo.sp_Spec_SPC_Offline_Config_Update
    @SpecOfflineID  INT,
    @NewMax         DECIMAL(6,3)   = NULL,
    @NewMin         DECIMAL(6,3)   = NULL,
    @NewUCL         DECIMAL(6,3)   = NULL,
    @NewCL          DECIMAL(6,3)   = NULL,
    @NewLCL         DECIMAL(6,3)   = NULL,
    @NewI_Max       DECIMAL(6,3)   = NULL,
    @NewI_Min       DECIMAL(6,3)   = NULL,
    @NewMR_Max      DECIMAL(6,3)   = NULL,
    @NewMR_Min      NVARCHAR(6)    = NULL,
    @NewUnit        NVARCHAR(10)   = NULL,
    @NewFrequency   NVARCHAR(100)  = NULL,
    @Reason         NVARCHAR(MAX)  = NULL,
    @UpdateDate     DATETIME2(0)   = NULL,
    @UpdateBy       INT            = NULL
AS
BEGIN
    SET NOCOUNT ON

    IF NOT EXISTS (SELECT 1 FROM dbo.OfflineSpecConfig WHERE ID = @SpecOfflineID)
    BEGIN
        RAISERROR('Spec ID %d not found', 16, 1, @SpecOfflineID)
        RETURN
    END

    -- Log before update
    INSERT INTO dbo.OfflineSpecConfig_Log
        (SpecOfflineID,
         OldMax, NewMax, OldMin, NewMin,
         OldUCL, NewUCL, OldCL, NewCL, OldLCL, NewLCL,
         [OldI-Max], [NewI-Max], [OldI-Min], [NewI-Min],
         [OldMR-Max], [NewMR-Max], [OldMR-Min], [NewMR-Min],
         Reason, UpdateDate, UpdateBy)
    SELECT
        @SpecOfflineID,
        s.[Max], @NewMax, s.[Min], @NewMin,
        s.UCL, @NewUCL, s.CL, @NewCL, s.LCL, @NewLCL,
        s.[I-Max], @NewI_Max, s.[I-Min], @NewI_Min,
        s.[MR-Max], @NewMR_Max, s.[MR-Min], @NewMR_Min,
        @Reason, @UpdateDate, @UpdateBy
    FROM dbo.OfflineSpecConfig s
    WHERE s.ID = @SpecOfflineID

    -- Update
    UPDATE dbo.OfflineSpecConfig
    SET
        [Max]       = ISNULL(@NewMax, [Max]),
        [Min]       = ISNULL(@NewMin, [Min]),
        UCL         = @NewUCL,
        CL          = @NewCL,
        LCL         = @NewLCL,
        [I-Max]     = ISNULL(@NewI_Max, [I-Max]),
        [I-Min]     = ISNULL(@NewI_Min, [I-Min]),
        [MR-Max]    = ISNULL(@NewMR_Max, [MR-Max]),
        [MR-Min]    = ISNULL(@NewMR_Min, [MR-Min]),
        Unit        = ISNULL(@NewUnit, Unit),
        Frequency   = ISNULL(@NewFrequency, Frequency),
        UpdateDate  = @UpdateDate,
        UpdateBy    = @UpdateBy
    WHERE ID = @SpecOfflineID

    -- Return updated row
    SELECT
        s.ID, s.ProcessName, s.Machine,
        s.[Max], s.[Min], s.UCL, s.CL, s.LCL,
        s.[I-Max], s.[I-Min], s.[MR-Max], s.[MR-Min],
        s.Unit, s.Frequency, s.UpdateDate, s.UpdateBy
    FROM dbo.OfflineSpecConfig s
    WHERE s.ID = @SpecOfflineID
END
GO

PRINT '  Created SP: sp_Spec_SPC_Offline_Config_Update'
GO

-- ************************************************************
-- PART 2: FDB_QC — Data Tables & SPs
-- ************************************************************
USE [FDB_QC]
GO

PRINT ''
PRINT '-- PART 2: FDB_QC --'
GO

-- ─── 2.1 DROP EXISTING SPs ───────────────────────────────────
IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Get', 'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Get
GO

IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Insert', 'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Insert
GO

IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Update', 'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Update
GO

IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Delete', 'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Delete
GO

PRINT '  Dropped existing SPs (if any)'
GO

-- ─── 2.2 DROP & CREATE DATA TABLE ────────────────────────────
IF OBJECT_ID('dbo.OfflineData_F', 'U') IS NOT NULL
    DROP TABLE dbo.OfflineData_F
GO

CREATE TABLE dbo.OfflineData_F (
    ID            INT IDENTITY(1,1) PRIMARY KEY,
    Process       NVARCHAR(50)  NOT NULL,
    DateTime      DATETIME2(0)  NOT NULL,
    LotMOID       INT           NULL,
    LotMO         NVARCHAR(100) NULL,
    Shift         NVARCHAR(3)   NULL,
    SpecOfflineID INT           NOT NULL,
    Head          NVARCHAR(50)  NULL,
    X1            DECIMAL(7,4)  NULL,
    X2            DECIMAL(7,4)  NULL,
    X3            DECIMAL(7,4)  NULL,
    X4            DECIMAL(7,4)  NULL,
    X5            DECIMAL(7,4)  NULL,
    Avg           DECIMAL(7,4)  NULL,
    Value         DECIMAL(7,4)  NULL,
    CreatedAt     DATETIME2(0)  DEFAULT GETDATE()
)
GO

CREATE NONCLUSTERED INDEX IX_OfflineData_F_Lookup
    ON dbo.OfflineData_F (Process, SpecOfflineID, DateTime)
    INCLUDE (Shift, Head)
GO

PRINT '  Created table: OfflineData_F'
GO

-- ─── 2.3 INSERT SAMPLE DATA ─────────────────────────────────

PRINT '  Inserting sample data...'
GO

-- ═══ OVEN DATA (SpecID=1: OVEN-01, Max=85, Min=75) ══════════
;WITH OvenDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N as n
    FROM (SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N FROM sys.all_objects a CROSS JOIN sys.all_objects b) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oven',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-OV-' + RIGHT('000' + CAST(d.n * 3 + s.seq AS VARCHAR), 4),
    s.shift,
    1,
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(76.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4)),
    CAST(76.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4))
FROM OvenDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
GO

-- OVEN-02 (SpecID=2, Max=90, Min=80)
;WITH OvenDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N as n
    FROM (SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N FROM sys.all_objects a CROSS JOIN sys.all_objects b) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oven',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-OV2-' + RIGHT('000' + CAST(d.n * 3 + s.seq AS VARCHAR), 4),
    s.shift,
    2,
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(81.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4)),
    CAST(81.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4))
FROM OvenDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
GO

-- ═══ FRIGE DATA (SpecID=5: FRIGE-01, Max=-15, Min=-25) ══════
;WITH FrigeDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N as n
    FROM (SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N FROM sys.all_objects a CROSS JOIN sys.all_objects b) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Frige',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-FG-' + RIGHT('000' + CAST(d.n * 4 + s.seq AS VARCHAR), 4),
    s.shift,
    5,
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(-24.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4)),
    CAST(-24.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4))
FROM FrigeDates d
CROSS APPLY (VALUES (1, 7, N'A'), (2, 11, N'B'), (3, 15, N'B'), (4, 20, N'C')) s(seq, h, shift)
GO

-- FRIGE-02 (SpecID=6)
;WITH FrigeDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N as n
    FROM (SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N FROM sys.all_objects a CROSS JOIN sys.all_objects b) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Frige',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-FG2-' + RIGHT('000' + CAST(d.n * 3 + s.seq AS VARCHAR), 4),
    s.shift,
    6,
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(-24.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4)),
    CAST(-24.0 + (ABS(CHECKSUM(NEWID())) % 800) / 100.0 AS DECIMAL(7,4))
FROM FrigeDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 22, N'C')) s(seq, h, shift)
GO

-- ═══ ADH DATA (SpecID=12: ADH-LINE1) ═════════════════════════
;WITH AdhDates AS (
    SELECT DATEADD(DAY, n, '2026-03-01') AS dt, n
    FROM (VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9),
                 (10),(11),(12),(13),(14),(15),(16),(17),(18),(19),
                 (20),(21),(22),(23),(24),(25),(26),(27),(28),(29)) v(n)
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Adh',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-ADH-' + RIGHT('000' + CAST(d.n * 3 + s.seq AS VARCHAR), 4),
    s.shift,
    12,
    CASE WHEN ABS(CHECKSUM(NEWID())) % 2 = 0 THEN N'L' ELSE N'R' END,
    CAST(1.80 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(1.80 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(1.80 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(1.80 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(1.80 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    NULL,
    NULL
FROM AdhDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 22, N'C')) s(seq, h, shift)
GO

-- Calculate Avg for ADH-LINE1
UPDATE dbo.OfflineData_F
SET Avg = CAST((ISNULL(X1,0)+ISNULL(X2,0)+ISNULL(X3,0)+ISNULL(X4,0)+ISNULL(X5,0)) / 5.0 AS DECIMAL(7,4))
WHERE Process = N'Adh' AND SpecOfflineID = 12 AND X1 IS NOT NULL
GO

-- ADH-LINE2 (SpecID=13)
;WITH AdhDates AS (
    SELECT DATEADD(DAY, n, '2026-03-01') AS dt, n
    FROM (VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9),
                 (10),(11),(12),(13),(14)) v(n)
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Adh',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-ADH2-' + RIGHT('000' + CAST(d.n * 2 + s.seq AS VARCHAR), 4),
    s.shift,
    13,
    CASE WHEN ABS(CHECKSUM(NEWID())) % 2 = 0 THEN N'L' ELSE N'R' END,
    CAST(2.30 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(2.30 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(2.30 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(2.30 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    CAST(2.30 + (ABS(CHECKSUM(NEWID())) % 140) / 100.0 AS DECIMAL(7,4)),
    NULL, NULL
FROM AdhDates d
CROSS APPLY (VALUES (1, 9, N'A'), (2, 16, N'B')) s(seq, h, shift)
GO

UPDATE dbo.OfflineData_F
SET Avg = CAST((ISNULL(X1,0)+ISNULL(X2,0)+ISNULL(X3,0)+ISNULL(X4,0)+ISNULL(X5,0)) / 5.0 AS DECIMAL(7,4))
WHERE Process = N'Adh' AND SpecOfflineID = 13 AND X1 IS NOT NULL AND Avg IS NULL
GO

-- ═══ OIL DATA (SpecID=14: OIL-MC01, Max=0.8, Min=0.2) ═══════
;WITH OilDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N as n
    FROM (SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N FROM sys.all_objects a CROSS JOIN sys.all_objects b) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oil',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-OIL-' + RIGHT('000' + CAST(d.n * 3 + s.seq AS VARCHAR), 4),
    s.shift,
    14,
    CASE ABS(CHECKSUM(NEWID())) % 3 WHEN 0 THEN N'A' WHEN 1 THEN N'B' ELSE NULL END,
    CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    NULL,
    NULL
FROM OilDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
GO

-- OIL-MC02 (SpecID=15)
;WITH OilDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N as n
    FROM (SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N FROM sys.all_objects a CROSS JOIN sys.all_objects b) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oil',
    DATEADD(HOUR, s.h, d.dt),
    N'LOT-OIL2-' + RIGHT('000' + CAST(d.n * 2 + s.seq AS VARCHAR), 4),
    s.shift,
    15,
    CASE ABS(CHECKSUM(NEWID())) % 3 WHEN 0 THEN N'A' WHEN 1 THEN N'B' ELSE NULL END,
    CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)),
    NULL,
    NULL
FROM OilDates d
CROSS APPLY (VALUES (1, 9, N'A'), (2, 17, N'B')) s(seq, h, shift)
GO

UPDATE dbo.OfflineData_F
SET 
  X4 = CASE WHEN X4 IS NULL THEN CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)) ELSE X4 END,
  X5 = CASE WHEN X5 IS NULL THEN CAST(0.25 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)) ELSE X5 END
WHERE Process = N'Oil' AND SpecOfflineID = 14
GO

UPDATE dbo.OfflineData_F
SET 
  X4 = CASE WHEN X4 IS NULL THEN CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)) ELSE X4 END,
  X5 = CASE WHEN X5 IS NULL THEN CAST(0.35 + (ABS(CHECKSUM(NEWID())) % 50) / 100.0 AS DECIMAL(7,4)) ELSE X5 END
WHERE Process = N'Oil' AND SpecOfflineID = 15
GO

UPDATE dbo.OfflineData_F
SET 
  Avg = CASE 
           WHEN Head IN (N'A', N'B') THEN CAST((ISNULL(X1,0)+ISNULL(X2,0)+ISNULL(X3,0)) / 3.0 AS DECIMAL(7,4))
           ELSE CAST((ISNULL(X1,0)+ISNULL(X2,0)+ISNULL(X3,0)+ISNULL(X4,0)+ISNULL(X5,0)) / 5.0 AS DECIMAL(7,4))
        END,
  Value = CASE 
           WHEN Head IN (N'A', N'B') THEN CAST((ISNULL(X1,0)+ISNULL(X2,0)+ISNULL(X3,0)) / 3.0 AS DECIMAL(7,4))
           ELSE CAST((ISNULL(X1,0)+ISNULL(X2,0)+ISNULL(X3,0)+ISNULL(X4,0)+ISNULL(X5,0)) / 5.0 AS DECIMAL(7,4))
        END
WHERE Process = N'Oil' AND Avg IS NULL
GO

PRINT '  Sample data inserted'
GO

-- ─── 2.4 CREATE SP: sp_SPC_Offline_Data_F_Get ────────────────
CREATE PROCEDURE dbo.sp_SPC_Offline_Data_F_Get
    @StartDate      DATETIME       = NULL,
    @EndDate        DATETIME       = NULL,
    @SpecOfflineID  INT,
    @Process        NVARCHAR(50),
    @MonthlyOrDaily NVARCHAR(50)   = NULL,
    @Month          INT            = NULL,
    @Year           INT            = NULL,
    @Shift          NVARCHAR(10)   = NULL,
    @Head           NVARCHAR(50)   = NULL
AS
BEGIN
    SET NOCOUNT ON

    DECLARE @FilterStart DATETIME
    DECLARE @FilterEnd   DATETIME

    IF @MonthlyOrDaily = 'Monthly' AND @Month IS NOT NULL AND @Year IS NOT NULL
    BEGIN
        SET @FilterStart = DATEFROMPARTS(@Year, @Month, 1)
        SET @FilterEnd   = EOMONTH(@FilterStart)
    END
    ELSE IF @StartDate IS NOT NULL AND @EndDate IS NOT NULL
    BEGIN
        SET @FilterStart = @StartDate
        SET @FilterEnd   = @EndDate
    END
    ELSE IF @Month IS NOT NULL AND @Year IS NOT NULL
    BEGIN
        SET @FilterStart = DATEFROMPARTS(@Year, @Month, 1)
        SET @FilterEnd   = EOMONTH(@FilterStart)
    END

    SELECT
        d.ID,
        d.DateTime,
        d.LotMOID,
        d.LotMO,
        d.Shift,
        d.SpecOfflineID,
        d.Head,
        d.X1, 
        d.X2, 
        d.X3, 
        CASE WHEN d.Process = N'Oil' AND @Head IS NOT NULL THEN NULL ELSE d.X4 END AS X4, 
        CASE WHEN d.Process = N'Oil' AND @Head IS NOT NULL THEN NULL ELSE d.X5 END AS X5,
        CASE WHEN d.Process = N'Oil' AND @Head IS NOT NULL 
             THEN CAST((ISNULL(d.X1,0)+ISNULL(d.X2,0)+ISNULL(d.X3,0)) / 3.0 AS DECIMAL(7,4)) 
             ELSE d.Avg 
        END AS Avg,
        CASE WHEN d.Process = N'Oil' AND @Head IS NOT NULL 
             THEN CAST((ISNULL(d.X1,0)+ISNULL(d.X2,0)+ISNULL(d.X3,0)) / 3.0 AS DECIMAL(7,4)) 
             ELSE d.Value 
        END AS Value
    FROM dbo.OfflineData_F d
    WHERE d.Process = @Process
      AND d.SpecOfflineID = @SpecOfflineID
      AND (@FilterStart IS NULL OR d.DateTime >= @FilterStart)
      AND (@FilterEnd   IS NULL OR d.DateTime < DATEADD(DAY, 1, @FilterEnd))
      AND (@Shift IS NULL OR d.Shift = @Shift)
      AND (@Head  IS NULL OR d.Head  = @Head)
    ORDER BY d.DateTime ASC
END
GO

PRINT '  Created SP: sp_SPC_Offline_Data_F_Get'
GO

-- ─── 2.5 CREATE SP: sp_SPC_Offline_Data_F_Insert ─────────────
CREATE PROCEDURE dbo.sp_SPC_Offline_Data_F_Insert
    @Process        NVARCHAR(50),
    @DateTime       DATETIME2(0),
    @LotMO          NVARCHAR(100)  = NULL,
    @Shift          NVARCHAR(3)    = NULL,
    @SpecOfflineID  INT,
    @Head           NVARCHAR(3)    = NULL,
    @X1             DECIMAL(7,4)   = NULL,
    @X2             DECIMAL(7,4)   = NULL,
    @X3             DECIMAL(7,4)   = NULL,
    @X4             DECIMAL(7,4)   = NULL,
    @X5             DECIMAL(7,4)   = NULL,
    @AvgOrValue     DECIMAL(7,4)
AS
BEGIN
    SET NOCOUNT ON

    DECLARE @Avg   DECIMAL(7,4) = @AvgOrValue
    DECLARE @Value DECIMAL(7,4) = @AvgOrValue

    INSERT INTO dbo.OfflineData_F
        (Process, DateTime, LotMO, Shift, SpecOfflineID, Head,
         X1, X2, X3, X4, X5, Avg, Value)
    VALUES
        (@Process, @DateTime, @LotMO, @Shift, @SpecOfflineID, @Head,
         @X1, @X2, @X3, @X4, @X5, @Avg, @Value)

    SELECT
        d.ID, d.DateTime, d.LotMOID, d.LotMO,
        d.Shift, d.SpecOfflineID, d.Head,
        d.X1, d.X2, d.X3, d.X4, d.X5,
        d.Avg, d.Value
    FROM dbo.OfflineData_F d
    WHERE d.ID = SCOPE_IDENTITY()
END
GO

PRINT '  Created SP: sp_SPC_Offline_Data_F_Insert'
GO

-- ─── 2.6 CREATE SP: sp_SPC_Offline_Data_F_Update ─────────────
CREATE PROCEDURE dbo.sp_SPC_Offline_Data_F_Update
    @ID       INT,
    @Process  NVARCHAR(50),
    @Head     NVARCHAR(50)   = NULL,
    @X1       DECIMAL(7,4)   = NULL,
    @X2       DECIMAL(7,4)   = NULL,
    @X3       DECIMAL(7,4)   = NULL,
    @X4       DECIMAL(7,4)   = NULL,
    @X5       DECIMAL(7,4)   = NULL,
    @Avg      DECIMAL(7,4)   = NULL,
    @Value    DECIMAL(7,4)   = NULL
AS
BEGIN
    SET NOCOUNT ON

    UPDATE dbo.OfflineData_F
    SET
        Head  = ISNULL(@Head, Head),
        X1    = ISNULL(@X1, X1),
        X2    = ISNULL(@X2, X2),
        X3    = ISNULL(@X3, X3),
        X4    = ISNULL(@X4, X4),
        X5    = ISNULL(@X5, X5),
        Avg   = ISNULL(@Avg, ISNULL(@Value, Avg)),
        Value = ISNULL(@Value, ISNULL(@Avg, Value))
    WHERE ID = @ID
      AND Process = @Process

    SELECT
        d.ID, d.DateTime, d.LotMOID, d.LotMO,
        d.Shift, d.SpecOfflineID, d.Head,
        d.X1, d.X2, d.X3, d.X4, d.X5,
        d.Avg, d.Value
    FROM dbo.OfflineData_F d
    WHERE d.ID = @ID
END
GO

PRINT '  Created SP: sp_SPC_Offline_Data_F_Update'
GO

-- ─── 2.7 CREATE SP: sp_SPC_Offline_Data_F_Delete ─────────────
CREATE PROCEDURE dbo.sp_SPC_Offline_Data_F_Delete
    @ID INT
AS
BEGIN
    SET NOCOUNT ON
    DELETE FROM dbo.OfflineData_F WHERE ID = @ID
END
GO

PRINT '  Created SP: sp_SPC_Offline_Data_F_Delete'
GO

-- ═══════════════════════════════════════════════════════════════
-- VERIFICATION
-- ═══════════════════════════════════════════════════════════════

PRINT ''
PRINT '-- VERIFICATION --'
GO

USE [FDB_Master]
GO

SELECT 'OfflineType' AS [Table], COUNT(*) AS [Cnt] FROM dbo.OfflineType
UNION ALL
SELECT 'OfflineModel', COUNT(*) FROM dbo.OfflineModel
UNION ALL
SELECT 'OfflineSpecConfig', COUNT(*) FROM dbo.OfflineSpecConfig
GO

USE [FDB_QC]
GO

SELECT Process, COUNT(*) AS [Cnt]
FROM dbo.OfflineData_F
GROUP BY Process
ORDER BY Process
GO

PRINT ''
PRINT '============================================================'
PRINT '  SPC OFFLINE DB SETUP — COMPLETE'
PRINT '  ' + CONVERT(VARCHAR, GETDATE(), 120)
PRINT '============================================================'
GO
