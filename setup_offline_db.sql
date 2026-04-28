-- ============================================================
-- SPC Offline Database Setup Script (FULL - CORRECTED)
-- สร้าง Tables, Stored Procedures, และ Sample Data
-- สำหรับ FDB_Master (Spec) และ FDB_QC (Data)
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

-- ─── 1.2 DROP ALL FK CONSTRAINTS ─────────────────────────────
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

-- ─── 1.3 DROP TABLES ─────────────────────────────────────────
IF OBJECT_ID('dbo.OfflineSpecConfig_Log', 'U') IS NOT NULL DROP TABLE dbo.OfflineSpecConfig_Log
GO
IF OBJECT_ID('dbo.OfflineSpecConfig', 'U') IS NOT NULL DROP TABLE dbo.OfflineSpecConfig
GO
IF OBJECT_ID('dbo.OfflineModel', 'U') IS NOT NULL DROP TABLE dbo.OfflineModel
GO
IF OBJECT_ID('dbo.OfflineType', 'U') IS NOT NULL DROP TABLE dbo.OfflineType
GO
PRINT '  Dropped existing tables (if any)'
GO

-- ─── 1.4 CREATE TABLES ───────────────────────────────────────

CREATE TABLE dbo.OfflineType (
    ID      INT IDENTITY(1,1) PRIMARY KEY,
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

-- OfflineSpecConfig: เพิ่ม MR_CL, แก้ MR_Min เป็น DECIMAL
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
    [I_Max]     DECIMAL(10,4) NULL,
    [I_Min]     DECIMAL(10,4) NULL,
    [MR_Max]    DECIMAL(10,4) NULL,
    [MR_CL]     DECIMAL(10,4) NULL,   -- เพิ่มใหม่ (R-CL / MR-CL)
    [MR_Min]    DECIMAL(10,4) NULL,   -- แก้จาก NVARCHAR → DECIMAL
    Unit        NVARCHAR(10)  NULL,
    Frequency   NVARCHAR(100) NULL,
    UpdateDate  DATETIME2(0)  NULL,
    UpdateBy    INT           NULL
)
GO

-- OfflineSpecConfig_Log: เพิ่ม MR_CL, แก้ MR_Min เป็น DECIMAL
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
    [OldI_Max]      DECIMAL(10,4) NULL,
    [NewI_Max]      DECIMAL(10,4) NULL,
    [OldI_Min]      DECIMAL(10,4) NULL,
    [NewI_Min]      DECIMAL(10,4) NULL,
    [OldMR_Max]     DECIMAL(10,4) NULL,
    [NewMR_Max]     DECIMAL(10,4) NULL,
    [OldMR_CL]      DECIMAL(10,4) NULL,   -- เพิ่มใหม่
    [NewMR_CL]      DECIMAL(10,4) NULL,   -- เพิ่มใหม่
    [OldMR_Min]     DECIMAL(10,4) NULL,   -- แก้จาก NVARCHAR → DECIMAL
    [NewMR_Min]     DECIMAL(10,4) NULL,   -- แก้จาก NVARCHAR → DECIMAL
    Reason          NVARCHAR(MAX) NULL,
    UpdateDate      DATETIME2(0)  NULL,
    UpdateBy        INT           NULL
)
GO

PRINT '  Created tables: OfflineType, OfflineModel, OfflineSpecConfig, OfflineSpecConfig_Log'
GO

-- ─── 1.5 INSERT TYPES ────────────────────────────────────────
-- ตามรูป: ModelTypeID 1=ALL, 2=RW/SB, 3=M/SB, 4=POM (X-series)
-- กำหนด Type ให้ตรงกับข้อมูล
INSERT INTO dbo.OfflineType ([Type]) VALUES
    (N'ALL'),   -- ID=1
    (N'ABS'),   -- ID=2
    (N'PP'),    -- ID=3
    (N'POM'),   -- ID=4
    (N'DIOV')   -- ID=5
GO

-- ─── 1.6 INSERT MODELS (จากรูปทั้งหมด) ──────────────────────
-- ModelTypeID=4 (POM): ModelCoreID 1-8
-- ModelTypeID=1 (ALL): ModelCoreID 9-13
-- ModelTypeID=2 (ABS): ModelCoreID 14-19
-- ModelTypeID=3 (PP):  ModelCoreID 20-22

INSERT INTO dbo.OfflineModel (ModelTypeID, ModelCoreID, FullModelName) VALUES
    -- POM models (ModelTypeID=4)
    (4,  1,  N'X2689L'),
    (4,  2,  N'X2869R'),
    (4,  3,  N'X2867L'),
    (4,  4,  N'X2867R'),
    (4,  5,  N'X2977'),
    (4,  6,  N'X3296'),
    (4,  7,  N'X3296_X3466L'),
    (4,  8,  N'X3439L'),
    (4,  9,  N'X3439R'),
    (4,  10, N'X3466R'),
    -- ALL models (ModelTypeID=1)
    (1,  11, N'V1CMR'),
    (1,  12, N'V2BS'),
    (1,  13, N'C3GW'),
    (1,  14, N'V4G'),
    (1,  15, N'C4G'),
    -- ABS models (ModelTypeID=2)
    (2,  16, N'RW1MB'),
    (2,  17, N'RW1SB'),
    (2,  18, N'RW2SB'),
    (2,  19, N'RW2MB'),
    (2,  20, N'SB1B'),
    (2,  21, N'SB2B'),
    -- PP models (ModelTypeID=3)
    (3,  22, N'M11B'),
    (3,  23, N'SB3B'),
    (3,  24, N'SB4B'),
    -- DIOV models (ModelTypeID=5)
    (5,  50, N'D101L'),
    (5,  51, N'D101R'),
    -- Special ALL (ModelCoreID=999)
    (1,  999, N'ALL')
GO

PRINT '  Inserted OfflineType and OfflineModel'
GO

-- ─── 1.7 INSERT SPEC DATA ────────────────────────────────────

-- ════════════════════════════════════════════════════════
-- OIL SPEC (ตรงกับภาพ 1)
-- คอลัมน์: ID | ProcessName | Max | UCL | CL | LCL | Min | R-UCL(MR_Max) | R-CL(MR_CL) | R-LCL(MR_Min)
-- หมายเหตุ: Oil ใช้ I-MR chart → UCL/CL/LCL = Individual chart, MR_Max/MR_CL/MR_Min = MR chart
-- ════════════════════════════════════════════════════════
-- Row1: ID=1   Max=8.000  UCL=6.500  CL=7.000  LCL=6.200  Min=6.000  MR_Max=0.450  MR_CL=0.225  MR_Min=0.000
-- Row2: ID=11  Max=6.200  UCL=6.200  CL=5.850  LCL=5.500  Min=5.500  MR_Max=0.250  MR_CL=0.125  MR_Min=0.000
-- Row3: ID=12  Max=6.200  UCL=6.200  CL=5.850  LCL=5.500  Min=5.500  MR_Max=0.250  MR_CL=0.125  MR_Min=0.000
-- Row4: ID=13  Max=6.200  UCL=6.200  CL=5.850  LCL=5.500  Min=5.500  MR_Max=0.000  MR_CL=0.000  MR_Min=0.000
-- Row5: ID=14  Max=2.100  UCL=2.080  CL=2.000  LCL=1.920  Min=1.900  MR_Max=0.100  MR_CL=0.050  MR_Min=0.000

INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID,
     [Max], [Min], UCL, CL, LCL,
     [I_Max], [I_Min], [MR_Max], [MR_CL], [MR_Min],
     Unit, Frequency)
VALUES
    -- Oil machine group 1 (ทุก model → 999=ALL)
    (N'Oil amount after oil filled', N'OIL-MC01', 999,
     8.000, 6.000, 6.500, 7.000, 6.200,
     NULL, NULL, 0.450, 0.225, 0.000,
     N'mg', N'2 times / shift'),

    -- Oil machine group 11-13 (L side)
    (N'Oil amount after oil filled', N'OIL-MC11L', 999,
     6.200, 5.500, 6.200, 5.850, 5.500,
     NULL, NULL, 0.250, 0.125, 0.000,
     N'mg', N'2 times / shift'),

    (N'Oil amount after oil filled', N'OIL-MC12L', 999,
     6.200, 5.500, 6.200, 5.850, 5.500,
     NULL, NULL, 0.250, 0.125, 0.000,
     N'mg', N'2 times / shift'),

    (N'Oil amount after oil filled', N'OIL-MC13L', 999,
     6.200, 5.500, 6.200, 5.850, 5.500,
     NULL, NULL, 0.000, 0.000, 0.000,
     N'mg', N'2 times / shift'),

    -- Oil machine group 14 (smaller nozzle / 1 time per 2 hours)
    (N'Oil amount after oil filled', N'OIL-MC14', 999,
     2.100, 1.900, 2.080, 2.000, 1.920,
     NULL, NULL, 0.100, 0.050, 0.000,
     N'mg', N'1 times / 2 hours'),

    -- ── R side (mirror of L spec ที่มี L/R แยก) ──────────────
    (N'Oil amount after oil filled', N'OIL-MC11R', 999,
     6.200, 5.500, 6.200, 5.850, 5.500,
     NULL, NULL, 0.250, 0.125, 0.000,
     N'mg', N'2 times / shift'),

    (N'Oil amount after oil filled', N'OIL-MC12R', 999,
     6.200, 5.500, 6.200, 5.850, 5.500,
     NULL, NULL, 0.250, 0.125, 0.000,
     N'mg', N'2 times / shift'),

    (N'Oil amount after oil filled', N'OIL-MC13R', 999,
     6.200, 5.500, 6.200, 5.850, 5.500,
     NULL, NULL, 0.000, 0.000, 0.000,
     N'mg', N'2 times / shift'),

    -- DIOV Oil MC (ModelCoreID 50, 51)
    (N'Oil amount after oil filled', N'OIL-MC50L', 50,
     7.500, 6.500, 7.300, 7.000, 6.700,
     NULL, NULL, 0.300, 0.150, 0.000,
     N'mg', N'2 times / shift'),

    (N'Oil amount after oil filled', N'OIL-MC50R', 51,
     7.500, 6.500, 7.300, 7.000, 6.700,
     NULL, NULL, 0.300, 0.150, 0.000,
     N'mg', N'2 times / shift')
GO

-- ════════════════════════════════════════════════════════
-- ADHESIVE SPEC (ตรงกับภาพ 2)
-- คอลัมน์: ID | Type | ModelCoreName | ProcessName | Machine | Max | UCL | CL | LCL | Min | MR-Max | MR-CL | MR-Min
-- ════════════════════════════════════════════════════════
-- Row1: ID=2   POM X2977        BAR-001  Max=0.050 UCL=0.022 CL=0.030 LCL=0.012 Min=0.010 MR_Max=0.007 MR_CL=0.004 MR_Min=0.000
-- Row2: ID=7   POM X3296_X3466  BAR-044  Max=0.030 UCL=0.020 CL=0.020 LCL=0.012 Min=0.010 MR_Max=0.035 MR_CL=0.018 MR_Min=0.000
-- Row3: ID=8   POM X3466        BAR-044  Max=0.030 UCL=0.020 CL=0.020 LCL=0.012 Min=0.010 MR_Max=0.035 MR_CL=0.018 MR_Min=0.000
-- Row4: ID=9   POM X3439        ARA-001  Max=0.030 UCL=0.022 CL=0.020 LCL=0.012 Min=0.010 MR_Max=0.007 MR_CL=0.004 MR_Min=0.000
-- Row5: ID=10  POM X2867        BAR-103  Max=0.400 UCL=0.360 CL=0.350 LCL=0.330 Min=0.300 MR_Max=0.026 MR_CL=0.013 MR_Min=0.000
--
-- หมายเหตุ: แต่ละ model มีทั้ง L และ R → ใช้ ModelCoreID ตรงกับ FullModelName ในตาราง OfflineModel
-- X2977   = ModelCoreID 5
-- X3296_X3466L = ModelCoreID 7  (X3296_X3466 = ทั้ง L)
-- X3466R  = ModelCoreID 10
-- X3439L  = ModelCoreID 8, X3439R = ModelCoreID 9
-- X2867L  = ModelCoreID 3, X2867R = ModelCoreID 4

INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID,
     [Max], [Min], UCL, CL, LCL,
     [I_Max], [I_Min], [MR_Max], [MR_CL], [MR_Min],
     Unit, Frequency)
VALUES
    -- ── X2977 (ModelCoreID=5) ─────────────────────────────────
    -- (ภาพ: ID=2, POM, X2977, BAR-001)
    -- ทั้ง L และ R ใช้ spec เดียวกัน
    (N'Adhesive amount', N'BAR-001-L', 5,
     0.050, 0.010, 0.022, 0.030, 0.012,
     NULL, NULL, 0.007, 0.004, 0.000,
     N'mg', N'2 times / shift'),

    (N'Adhesive amount', N'BAR-001-R', 5,
     0.050, 0.010, 0.022, 0.030, 0.012,
     NULL, NULL, 0.007, 0.004, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X2689L (ModelCoreID=1) ────────────────────────────────
    (N'Adhesive amount', N'BAR-001-L', 1,
     0.050, 0.010, 0.022, 0.030, 0.012,
     NULL, NULL, 0.007, 0.004, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X2869R (ModelCoreID=2) ────────────────────────────────
    (N'Adhesive amount', N'BAR-001-R', 2,
     0.050, 0.010, 0.022, 0.030, 0.012,
     NULL, NULL, 0.007, 0.004, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X3296_X3466L (ModelCoreID=7, ภาพ: ID=7, BAR-044) ─────
    (N'Adhesive amount', N'BAR-044-L', 7,
     0.030, 0.010, 0.020, 0.020, 0.012,
     NULL, NULL, 0.035, 0.018, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X3466R (ModelCoreID=10, ภาพ: ID=8, BAR-044) ──────────
    (N'Adhesive amount', N'BAR-044-R', 10,
     0.030, 0.010, 0.020, 0.020, 0.012,
     NULL, NULL, 0.035, 0.018, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X3439L (ModelCoreID=8, ภาพ: ID=9, ARA-001) ───────────
    (N'Adhesive amount', N'ARA-001-L', 8,
     0.030, 0.010, 0.022, 0.020, 0.012,
     NULL, NULL, 0.007, 0.004, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X3439R (ModelCoreID=9, ภาพ: ID=9, ARA-001) ───────────
    (N'Adhesive amount', N'ARA-001-R', 9,
     0.030, 0.010, 0.022, 0.020, 0.012,
     NULL, NULL, 0.007, 0.004, 0.000,
     N'mg', N'2 times / shift'),

    -- ── X2867L (ModelCoreID=3, ภาพ: ID=10, BAR-103) ──────────
    (N'Adhesive amount', N'BAR-103-L', 3,
     0.400, 0.300, 0.360, 0.350, 0.330,
     NULL, NULL, 0.026, 0.013, 0.000,
     N'mg', N'1 times / 2 hours'),

    -- ── X2867R (ModelCoreID=4, ภาพ: ID=10, BAR-103) ──────────
    (N'Adhesive amount', N'BAR-103-R', 4,
     0.400, 0.300, 0.360, 0.350, 0.330,
     NULL, NULL, 0.026, 0.013, 0.000,
     N'mg', N'1 times / 2 hours'),

    -- ── X3296 (ModelCoreID=6) ─────────────────────────────────
    (N'Adhesive amount', N'BAR-044-L', 6,
     0.030, 0.010, 0.020, 0.020, 0.012,
     NULL, NULL, 0.035, 0.018, 0.000,
     N'mg', N'2 times / shift'),

    (N'Adhesive amount', N'BAR-044-R', 6,
     0.030, 0.010, 0.020, 0.020, 0.012,
     NULL, NULL, 0.035, 0.018, 0.000,
     N'mg', N'2 times / shift'),

    -- ── ABS RW1MB (ModelCoreID=16) ───────────────────────────
    (N'Adhesive amount', N'BAR-200-L', 16,
     0.060, 0.020, 0.045, 0.040, 0.035,
     NULL, NULL, 0.010, 0.005, 0.000,
     N'mg', N'2 times / shift'),

    (N'Adhesive amount', N'BAR-200-R', 16,
     0.060, 0.020, 0.045, 0.040, 0.035,
     NULL, NULL, 0.010, 0.005, 0.000,
     N'mg', N'2 times / shift'),

    -- DIOV Adhesive (ModelCoreID 50, 51)
    (N'Adhesive amount', N'BAR-500-L', 50,
     0.100, 0.020, 0.080, 0.060, 0.040,
     NULL, NULL, 0.015, 0.008, 0.000,
     N'mg', N'2 times / shift'),

    (N'Adhesive amount', N'BAR-500-R', 51,
     0.100, 0.020, 0.080, 0.060, 0.040,
     NULL, NULL, 0.015, 0.008, 0.000,
     N'mg', N'2 times / shift')
GO

-- ════════════════════════════════════════════════════════
-- BAKING OVEN SPEC
-- ════════════════════════════════════════════════════════
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID,
     [Max], [Min], UCL, CL, LCL,
     [I_Max], [I_Min], [MR_Max], [MR_CL], [MR_Min],
     Unit, Frequency)
VALUES
    (N'Baking Oven', N'OVN-011', 1,
     115.000, 100.000, NULL, 105.000, NULL,
     109.000, 101.000, 0.000, NULL, 0.000,
     N'°C', NULL),

    (N'Baking Oven', N'OVN-020', 4,
     110.000, 100.000, NULL, 105.000, NULL,
     109.000, 101.000, 0.000, NULL, 0.000,
     N'°C', NULL),

    (N'Baking Oven', N'OVV-011', 7,
     110.000, 100.000, NULL, 105.000, NULL,
     109.000, 101.000, 0.000, NULL, 0.000,
     N'°C', NULL)
GO

-- ════════════════════════════════════════════════════════
-- REFRIGERATOR SPEC
-- ════════════════════════════════════════════════════════
INSERT INTO dbo.OfflineSpecConfig
    (ProcessName, Machine, ModelCoreID,
     [Max], [Min], UCL, CL, LCL,
     [I_Max], [I_Min], [MR_Max], [MR_CL], [MR_Min],
     Unit, Frequency)
VALUES
    (N'Refrigerator', N'FSFZ-002', 999,
     -38.000, -48.000, -41.000, -43.000, -45.000,
     0.000, 0.000, 0.000, NULL, 0.000,
     N'°C', N'1 time / hour'),

    (N'Refrigerator', N'FSFZ-003', 999,
     -38.000, -48.000, -41.000, -43.000, -45.000,
     0.000, 0.000, 0.000, NULL, 0.000,
     N'°C', N'1 time / hour')
GO

PRINT '  Sample spec data inserted'
GO

-- ─── 1.8 CREATE SP: sp_Spec_SPC_Offline ──────────────────────
CREATE PROCEDURE dbo.sp_Spec_SPC_Offline
    @Process NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON

    DECLARE @DbProcess NVARCHAR(100) = @Process
    IF @Process = 'Oven' SET @DbProcess = 'Baking Oven'
    IF @Process = 'Frige' SET @DbProcess = 'Refrigerator'
    IF @Process = 'Adh' SET @DbProcess = 'Adhesive amount'
    IF @Process = 'Oil' SET @DbProcess = 'Oil amount after oil filled'

    -- [0] Types
    SELECT ID, [Type] FROM dbo.OfflineType ORDER BY ID

    -- [1] Models
    SELECT ModelTypeID, ModelCoreID, FullModelName
    FROM dbo.OfflineModel
    ORDER BY ModelTypeID, FullModelName

    -- [2] Machines
    SELECT s.ID, s.ProcessName, s.Machine
    FROM dbo.OfflineSpecConfig s
    WHERE s.ProcessName = @DbProcess
    ORDER BY s.ID

    -- [3] Spec (all rows for this process — I-MR style)
    IF @Process = 'Oil'
    BEGIN
        SELECT s.ID, s.ProcessName, s.[Max], s.UCL, s.CL, s.LCL, s.[Min],
               s.MR_Max AS [R-UCL], s.MR_CL AS [R-CL], s.MR_Min AS [R-LCL],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE IF @Process = 'Adh'
    BEGIN
        SELECT s.ID, s.ProcessName, s.[Max], s.[Min],
               s.UCL AS [I-Max], s.CL AS [I-CL], s.LCL AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_CL AS [MR-CL], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE IF @Process = 'Oven'
    BEGIN
        SELECT s.ID, s.ProcessName, s.[Max], s.[Min],
               s.I_Max AS [I-Max], s.I_Min AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE IF @Process = 'Frige'
    BEGIN
        SELECT s.ID, s.ProcessName, s.[Max], s.UCL, s.CL, s.LCL, s.[Min],
               s.I_Max AS [I-Max], s.I_Min AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE
    BEGIN
        SELECT s.ID, s.ProcessName, s.[Max], s.[Min], s.UCL, s.CL, s.LCL,
               s.I_Max AS [I-Max], s.I_Min AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_CL AS [MR-CL], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END

    -- [4] Spec full (with Type and Model info)
    -- NOTE: FullModelID (m.ID) ถูก return เพื่อให้ frontend ใช้สำหรับ insert/update
    IF @Process = 'Oil'
    BEGIN
        SELECT s.ID, ISNULL(t.[Type], N'ALL') AS [Type], ISNULL(m.FullModelName, N'ALL') AS ModelCoreName,
               m.ID AS FullModelID,
               s.ProcessName, s.Machine, s.[Max], s.UCL, s.CL, s.LCL, s.[Min],
               s.MR_Max AS [R-UCL], s.MR_CL AS [R-CL], s.MR_Min AS [R-LCL],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s
        LEFT JOIN dbo.OfflineModel m ON s.ModelCoreID = m.ModelCoreID
        LEFT JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
        WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE IF @Process = 'Adh'
    BEGIN
        -- ADH: ใช้ I-Max/I-CL/I-Min (alias จาก UCL/CL/LCL ใน DB) เหมือน I-MR chart
        SELECT s.ID, ISNULL(t.[Type], N'ALL') AS [Type], ISNULL(m.FullModelName, N'ALL') AS ModelCoreName,
               m.ID AS FullModelID,
               s.ProcessName, s.Machine, s.[Max], s.[Min],
               s.UCL AS [I-Max], s.CL AS [I-CL], s.LCL AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_CL AS [MR-CL], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s
        LEFT JOIN dbo.OfflineModel m ON s.ModelCoreID = m.ModelCoreID
        LEFT JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
        WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE IF @Process = 'Oven'
    BEGIN
        SELECT s.ID, ISNULL(t.[Type], N'ALL') AS [Type], ISNULL(m.FullModelName, N'ALL') AS ModelCoreName,
               m.ID AS FullModelID,
               s.ProcessName, s.Machine, s.[Max], s.[Min],
               s.I_Max AS [I-Max], s.I_Min AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s
        LEFT JOIN dbo.OfflineModel m ON s.ModelCoreID = m.ModelCoreID
        LEFT JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
        WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE IF @Process = 'Frige'
    BEGIN
        SELECT s.ID, ISNULL(t.[Type], N'ALL') AS [Type], ISNULL(m.FullModelName, N'ALL') AS ModelCoreName,
               m.ID AS FullModelID,
               s.ProcessName, s.Machine, s.[Max], s.UCL, s.CL, s.LCL, s.[Min],
               s.I_Max AS [I-Max], s.I_Min AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s
        LEFT JOIN dbo.OfflineModel m ON s.ModelCoreID = m.ModelCoreID
        LEFT JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
        WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
    ELSE
    BEGIN
        SELECT s.ID, ISNULL(t.[Type], N'ALL') AS [Type], ISNULL(m.FullModelName, N'ALL') AS ModelCoreName,
               m.ID AS FullModelID,
               s.ProcessName, s.Machine, s.[Max], s.[Min], s.UCL, s.CL, s.LCL,
               s.I_Max AS [I-Max], s.I_Min AS [I-Min],
               s.MR_Max AS [MR-Max], s.MR_CL AS [MR-CL], s.MR_Min AS [MR-Min],
               s.Unit, s.Frequency
        FROM dbo.OfflineSpecConfig s
        LEFT JOIN dbo.OfflineModel m ON s.ModelCoreID = m.ModelCoreID
        LEFT JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
        WHERE s.ProcessName = @DbProcess ORDER BY s.ID
    END
END
GO
PRINT '  Created SP: sp_Spec_SPC_Offline'
GO

-- ─── 1.9 CREATE SP: sp_Spec_SPC_Offline_Config_Update ────────
CREATE PROCEDURE dbo.sp_Spec_SPC_Offline_Config_Update
    @SpecOfflineID  INT,
    @NewMax         DECIMAL(10,4)  = NULL,
    @NewMin         DECIMAL(10,4)  = NULL,
    @NewUCL         DECIMAL(10,4)  = NULL,
    @NewCL          DECIMAL(10,4)  = NULL,
    @NewLCL         DECIMAL(10,4)  = NULL,
    @NewI_Max       DECIMAL(10,4)  = NULL,
    @NewI_Min       DECIMAL(10,4)  = NULL,
    @NewMR_Max      DECIMAL(10,4)  = NULL,
    @NewMR_CL       DECIMAL(10,4)  = NULL,   -- เพิ่มใหม่
    @NewMR_Min      DECIMAL(10,4)  = NULL,   -- แก้จาก NVARCHAR → DECIMAL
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
         [OldI_Max], [NewI_Max], [OldI_Min], [NewI_Min],
         [OldMR_Max], [NewMR_Max],
         [OldMR_CL],  [NewMR_CL],
         [OldMR_Min], [NewMR_Min],
         Reason, UpdateDate, UpdateBy)
    SELECT
        @SpecOfflineID,
        s.[Max],   @NewMax,   s.[Min],   @NewMin,
        s.UCL,     @NewUCL,   s.CL,      @NewCL,    s.LCL,    @NewLCL,
        s.[I_Max], @NewI_Max, s.[I_Min], @NewI_Min,
        s.[MR_Max],@NewMR_Max,
        s.[MR_CL], @NewMR_CL,
        s.[MR_Min],@NewMR_Min,
        @Reason, @UpdateDate, @UpdateBy
    FROM dbo.OfflineSpecConfig s
    WHERE s.ID = @SpecOfflineID

    -- Update
    UPDATE dbo.OfflineSpecConfig
    SET
        [Max]      = ISNULL(@NewMax,      [Max]),
        [Min]      = ISNULL(@NewMin,      [Min]),
        UCL        = @NewUCL,
        CL         = @NewCL,
        LCL        = @NewLCL,
        [I_Max]    = ISNULL(@NewI_Max,    [I_Max]),
        [I_Min]    = ISNULL(@NewI_Min,    [I_Min]),
        [MR_Max]   = ISNULL(@NewMR_Max,   [MR_Max]),
        [MR_CL]    = @NewMR_CL,
        [MR_Min]   = ISNULL(@NewMR_Min,   [MR_Min]),
        Unit       = ISNULL(@NewUnit,     Unit),
        Frequency  = ISNULL(@NewFrequency,Frequency),
        UpdateDate = @UpdateDate,
        UpdateBy   = @UpdateBy
    WHERE ID = @SpecOfflineID

    -- Return updated row
    SELECT
        s.ID, s.ProcessName, s.Machine,
        s.[Max], s.[Min], s.UCL, s.CL, s.LCL,
        s.[I_Max], s.[I_Min],
        s.[MR_Max], s.[MR_CL], s.[MR_Min],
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
IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Get',    'P') IS NOT NULL DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Get
GO
IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Insert', 'P') IS NOT NULL DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Insert
GO
IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Update', 'P') IS NOT NULL DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Update
GO
IF OBJECT_ID('dbo.sp_SPC_Offline_Data_F_Delete', 'P') IS NOT NULL DROP PROCEDURE dbo.sp_SPC_Offline_Data_F_Delete
GO
PRINT '  Dropped existing SPs (if any)'
GO

-- ─── 2.2 DROP & CREATE DATA TABLE ────────────────────────────
IF OBJECT_ID('dbo.OfflineData_F', 'U') IS NOT NULL DROP TABLE dbo.OfflineData_F
GO

CREATE TABLE dbo.OfflineData_F (
    ID            INT IDENTITY(1,1) PRIMARY KEY,
    Process       NVARCHAR(50)  NOT NULL,
    DateTime      DATETIME2(0)  NOT NULL,
    LotMOID       INT           NULL,
    LotMO         NVARCHAR(100) NULL,
    Shift         NVARCHAR(3)   NULL,
    SpecOfflineID INT           NOT NULL,
    FullModelID   INT           NULL,   -- เพิ่ม
    Head          NVARCHAR(50)  NULL,   -- L / R / NULL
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

-- ─── 2.3 INSERT SAMPLE DATA ──────────────────────────────────
PRINT '  Inserting sample data...'
GO

-- ════════════════════════════════════════════════════════
-- BAKING OVEN DATA
-- SpecOfflineID อ้างอิงตาม OfflineSpecConfig ที่ INSERT ข้างบน
-- OVN-011 → SpecID แรกของ Baking Oven (ตรวจสอบ ID จริงหลัง INSERT)
-- ════════════════════════════════════════════════════════
;WITH OvenDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Baking Oven',
    DATEADD(HOUR, s.h, d.dt),
    19,
    N'LotTestOven',
    s.shift,
    (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig
     WHERE ProcessName = N'Baking Oven' AND Machine = N'OVN-011'),
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(105.0 + 1.5 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 1.0 - 0.5 AS DECIMAL(7,4)),
    CAST(105.0 + 1.5 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 1.0 - 0.5 AS DECIMAL(7,4))
FROM OvenDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
GO

;WITH OvenDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Baking Oven',
    DATEADD(HOUR, s.h, d.dt),
    20,
    N'LotTestOven',
    s.shift,
    (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig
     WHERE ProcessName = N'Baking Oven' AND Machine = N'OVN-020'),
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(105.0 + 1.5 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 1.0 - 0.5 AS DECIMAL(7,4)),
    CAST(105.0 + 1.5 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 1.0 - 0.5 AS DECIMAL(7,4))
FROM OvenDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
GO

-- ════════════════════════════════════════════════════════
-- REFRIGERATOR DATA
-- ════════════════════════════════════════════════════════
;WITH FrigeDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Refrigerator',
    DATEADD(HOUR, s.h, d.dt),
    21,
    N'LotTestFrige',
    s.shift,
    (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig
     WHERE ProcessName = N'Refrigerator' AND Machine = N'FSFZ-002'),
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(-43.0 + 1.0 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.6 - 0.3 AS DECIMAL(7,4)),
    CAST(-43.0 + 1.0 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.6 - 0.3 AS DECIMAL(7,4))
FROM FrigeDates d
CROSS APPLY (VALUES (1, 7, N'A'), (2, 11, N'B'), (3, 15, N'B'), (4, 20, N'C')) s(seq, h, shift)
GO

;WITH FrigeDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Refrigerator',
    DATEADD(HOUR, s.h, d.dt),
    22,
    N'LotTestFrige',
    s.shift,
    (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig
     WHERE ProcessName = N'Refrigerator' AND Machine = N'FSFZ-003'),
    NULL,
    NULL, NULL, NULL, NULL, NULL,
    CAST(-43.0 + 1.0 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.6 - 0.3 AS DECIMAL(7,4)),
    CAST(-43.0 + 1.0 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.6 - 0.3 AS DECIMAL(7,4))
FROM FrigeDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 22, N'C')) s(seq, h, shift)
GO

-- ════════════════════════════════════════════════════════
-- OIL DATA — แยก L และ R ทุก machine
-- ════════════════════════════════════════════════════════
;WITH OilDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oil amount after oil filled',
    DATEADD(HOUR, s.h, d.dt),
    18,
    N'LotTestWeightOil',
    s.shift,
    spec.SpecID,
    hd.Head,
    CAST(5.85 + 0.15 * SIN(d.n / 2.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(5.85 + 0.15 * SIN(d.n / 2.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(5.85 + 0.15 * SIN(d.n / 2.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(5.85 + 0.15 * SIN(d.n / 2.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(5.85 + 0.15 * SIN(d.n / 2.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    NULL, NULL
FROM OilDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
CROSS APPLY (SELECT ID AS SpecID FROM FDB_Master.dbo.OfflineSpecConfig
             WHERE ProcessName = N'Oil amount after oil filled'
               AND Machine IN (N'OIL-MC11L', N'OIL-MC11R', N'OIL-MC12L', N'OIL-MC12R',
                               N'OIL-MC13L', N'OIL-MC13R')) spec(SpecID)
CROSS APPLY (VALUES
    (CASE WHEN spec.SpecID % 2 = 0 THEN N'R' ELSE N'L' END)
) hd(Head)
GO

-- OIL-MC01 (ไม่แยก L/R — ใช้ Head = NULL)
;WITH OilDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oil amount after oil filled',
    DATEADD(HOUR, s.h, d.dt),
    23,
    N'LotTestOil',
    s.shift,
    (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig
     WHERE ProcessName = N'Oil amount after oil filled' AND Machine = N'OIL-MC01'),
    NULL,
    CAST(6.60 + 0.2 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(6.60 + 0.2 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(6.60 + 0.2 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(6.60 + 0.2 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    CAST(6.60 + 0.2 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.1 - 0.05 AS DECIMAL(7,4)),
    NULL, NULL
FROM OilDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 20, N'C')) s(seq, h, shift)
GO

-- OIL-MC14 (1 time per 2 hours → 12 ครั้ง/วัน)
;WITH OilDates AS (
    SELECT DATEADD(DAY, n.N, '2026-01-01') AS dt, n.N AS n
    FROM (
        SELECT TOP 90 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS N
        FROM sys.all_objects a CROSS JOIN sys.all_objects b
    ) n
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oil amount after oil filled',
    DATEADD(HOUR, s.h, d.dt),
    18,
    N'LotTestWeightOil',
    s.shift,
    (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig
     WHERE ProcessName = N'Oil amount after oil filled' AND Machine = N'OIL-MC14'),
    NULL,
    CAST(2.00 + 0.03 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    CAST(2.00 + 0.03 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    CAST(2.00 + 0.03 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    CAST(2.00 + 0.03 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    CAST(2.00 + 0.03 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    NULL, NULL
FROM OilDates d
CROSS APPLY (
    VALUES (1,0,N'A'),(2,2,N'A'),(3,4,N'A'),(4,6,N'A'),
           (5,8,N'B'),(6,10,N'B'),(7,12,N'B'),(8,14,N'B'),
           (9,16,N'C'),(10,18,N'C'),(11,20,N'C'),(12,22,N'C')
) s(seq, h, shift)
GO

-- Update Avg และ Value สำหรับ Oil ทั้งหมด (ใช้ X1+X2+X3 / 3)
UPDATE dbo.OfflineData_F
SET
    Avg   = CAST((ISNULL(X1,0) + ISNULL(X2,0) + ISNULL(X3,0) + ISNULL(X4,0) + ISNULL(X5,0)) / 5.0 AS DECIMAL(7,4)),
    Value = CAST((ISNULL(X1,0) + ISNULL(X2,0) + ISNULL(X3,0) + ISNULL(X4,0) + ISNULL(X5,0)) / 5.0 AS DECIMAL(7,4))
WHERE Process = N'Oil amount after oil filled'
  AND X1 IS NOT NULL
  AND Avg IS NULL
GO

-- ════════════════════════════════════════════════════════
-- ADHESIVE DATA — แยก L และ R ทุก model ที่เป็น POM
-- ════════════════════════════════════════════════════════
;WITH AdhDates AS (
    SELECT DATEADD(DAY, n, '2026-03-01') AS dt, n
    FROM (
        VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9),
               (10),(11),(12),(13),(14),(15),(16),(17),(18),(19),
               (20),(21),(22),(23),(24),(25),(26),(27),(28),(29)
    ) v(n)
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Adhesive amount',
    DATEADD(HOUR, s.h, d.dt),
    17,
    N'LotTestWeightADH',
    s.shift,
    spec.SpecID,
    spec.Head,
    NULL, NULL, NULL, NULL, NULL,
    CAST(0.025 + 0.005 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 10000.0) * 2.0 - 0.01 AS DECIMAL(7,4)),
    CAST(0.025 + 0.005 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 10000.0) * 2.0 - 0.01 AS DECIMAL(7,4))
FROM AdhDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 22, N'C')) s(seq, h, shift)
CROSS APPLY (
    SELECT ID AS SpecID, 
           CASE WHEN Machine LIKE N'%-L' THEN N'L'
                WHEN Machine LIKE N'%-R' THEN N'R'
                ELSE NULL END AS Head
    FROM FDB_Master.dbo.OfflineSpecConfig
    WHERE ProcessName = N'Adhesive amount'
) spec(SpecID, Head)
GO

-- X2867 (BAR-103) มี spec ต่างออกไป → ค่าสูงกว่า
-- (แทรก data range ที่ถูกต้องสำหรับ BAR-103)
;WITH AdhDates AS (
    SELECT DATEADD(DAY, n, '2026-03-01') AS dt, n
    FROM (
        VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9),(10),(11),(12),(13),(14)
    ) v(n)
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Adhesive amount',
    DATEADD(HOUR, s.h, d.dt),
    24,
    N'LotTestAdh',
    s.shift,
    spec.SpecID,
    spec.Head,
    NULL, NULL, NULL, NULL, NULL,
    CAST(0.350 + 0.01 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 1000.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    CAST(0.350 + 0.01 * SIN(d.n / 3.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 1000.0) * 0.02 - 0.01 AS DECIMAL(7,4))
FROM AdhDates d
CROSS APPLY (VALUES (1, 9, N'A'), (2, 16, N'B')) s(seq, h, shift)
CROSS APPLY (
    SELECT ID AS SpecID,
           CASE WHEN Machine LIKE N'%-L' THEN N'L' ELSE N'R' END AS Head
    FROM FDB_Master.dbo.OfflineSpecConfig
    WHERE ProcessName = N'Adhesive amount' AND Machine LIKE N'BAR-103%'
) spec(SpecID, Head)
GO

-- Adhesive data already has Avg set
GO

-- ── DIOV DATA GENERATION (Adh & Oil) ─────────────────────────
-- DIOV Adh
;WITH DiovDates AS (
    SELECT DATEADD(DAY, n, '2026-04-01') AS dt, n
    FROM (
        SELECT TOP 30 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS n
        FROM sys.all_objects
    ) v
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Adhesive amount',
    DATEADD(HOUR, s.h, d.dt),
    50, N'LotDIOV-ADH', s.shift, spec.SpecID, spec.Head,
    NULL, NULL, NULL, NULL, NULL,
    CAST(0.060 + 0.01 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 1000.0) * 0.02 - 0.01 AS DECIMAL(7,4)),
    CAST(0.060 + 0.01 * SIN(d.n / 5.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 1000.0) * 0.02 - 0.01 AS DECIMAL(7,4))
FROM DiovDates d
CROSS APPLY (VALUES (1, 8, N'A'), (2, 14, N'B'), (3, 22, N'C')) s(seq, h, shift)
CROSS APPLY (
    SELECT ID AS SpecID, CASE WHEN Machine LIKE N'%-L' THEN N'L' ELSE N'R' END AS Head
    FROM FDB_Master.dbo.OfflineSpecConfig
    WHERE ProcessName = N'Adhesive amount' AND Machine LIKE N'BAR-500%'
) spec(SpecID, Head);

-- DIOV Oil
;WITH DiovDates AS (
    SELECT DATEADD(DAY, n, '2026-04-01') AS dt, n
    FROM (
        SELECT TOP 30 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 AS n
        FROM sys.all_objects
    ) v
)
INSERT INTO dbo.OfflineData_F
    (Process, DateTime, LotMOID, LotMO, Shift, SpecOfflineID, Head, X1, X2, X3, X4, X5, Avg, Value)
SELECT
    N'Oil amount after oil filled',
    DATEADD(HOUR, s.h, d.dt),
    51, N'LotDIOV-OIL', s.shift, spec.SpecID, spec.Head,
    v.val, v.val, v.val, v.val, v.val,
    v.val, v.val
FROM DiovDates d
CROSS APPLY (VALUES (1, 9, N'A'), (2, 15, N'B'), (3, 21, N'C')) s(seq, h, shift)
CROSS APPLY (
    SELECT ID AS SpecID, CASE WHEN Machine LIKE N'%-L' THEN N'L' ELSE N'R' END AS Head
    FROM FDB_Master.dbo.OfflineSpecConfig
    WHERE ProcessName = N'Oil amount after oil filled' AND Machine LIKE N'OIL-MC50%'
) spec(SpecID, Head)
CROSS APPLY (
    SELECT CAST(7.00 + 0.1 * SIN(d.n / 4.0) + ((ABS(CHECKSUM(NEWID())) % 100) / 100.0) * 0.2 - 0.1 AS DECIMAL(7,4)) AS val
) v;
GO

PRINT '  Sample data inserted'
GO

-- ════════════════════════════════════════════════════════
-- RANDOMIZE SOME DATA AS NP (NO PROCESS) FOR TESTING
-- ════════════════════════════════════════════════════════
UPDATE TOP (5) dbo.OfflineData_F
SET LotMO = N'NP', LotMOID = NULL, Avg = NULL, Value = NULL
WHERE Process = N'Baking Oven' 
  AND SpecOfflineID = (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig WHERE ProcessName = N'Baking Oven' AND Machine = N'OVN-020');

UPDATE TOP (5) dbo.OfflineData_F
SET LotMO = N'NP', LotMOID = NULL, Avg = NULL, Value = NULL
WHERE Process = N'Refrigerator' 
  AND SpecOfflineID = (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig WHERE ProcessName = N'Refrigerator' AND Machine = N'FSFZ-003');

UPDATE TOP (5) dbo.OfflineData_F
SET LotMO = N'NP', LotMOID = NULL, Avg = NULL, Value = NULL, X1 = NULL, X2 = NULL, X3 = NULL, X4 = NULL, X5 = NULL
WHERE Process = N'Oil amount after oil filled' 
  AND SpecOfflineID = (SELECT TOP 1 ID FROM FDB_Master.dbo.OfflineSpecConfig WHERE ProcessName = N'Oil amount after oil filled' AND Machine = N'OIL-MC01');

UPDATE TOP (5) dbo.OfflineData_F
SET LotMO = N'NP', LotMOID = NULL, Avg = NULL, Value = NULL
WHERE Process = N'Adhesive amount' 
  AND SpecOfflineID IN (SELECT ID FROM FDB_Master.dbo.OfflineSpecConfig WHERE ProcessName = N'Adhesive amount' AND Machine LIKE N'BAR-103%');
GO

-- ─── 2.4 CREATE SP: sp_SPC_Offline_Data_F_Get ────────────────
CREATE PROCEDURE dbo.sp_SPC_Offline_Data_F_Get
    @StartDate      DATETIME      = NULL,
    @EndDate        DATETIME      = NULL,
    @SpecOfflineID  INT,
    @Process        NVARCHAR(50),
    @MonthlyOrDaily NVARCHAR(50)  = NULL,
    @Month          INT           = NULL,
    @Year           INT           = NULL,
    @Shift          NVARCHAR(10)  = NULL,
    @Head           NVARCHAR(50)  = NULL
AS
BEGIN
    SET NOCOUNT ON

    DECLARE @DbProcess NVARCHAR(100) = @Process
    IF @Process = 'Oven' SET @DbProcess = 'Baking Oven'
    IF @Process = 'Frige' SET @DbProcess = 'Refrigerator'
    IF @Process = 'Adh' SET @DbProcess = 'Adhesive amount'
    IF @Process = 'Oil' SET @DbProcess = 'Oil amount after oil filled'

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
        d.X1, d.X2, d.X3,
        CASE WHEN d.Process = N'Oil amount after oil filled' AND @Head IS NOT NULL THEN NULL ELSE d.X4 END AS X4,
        CASE WHEN d.Process = N'Oil amount after oil filled' AND @Head IS NOT NULL THEN NULL ELSE d.X5 END AS X5,
        CASE WHEN d.Process = N'Oil amount after oil filled' AND @Head IS NOT NULL
             THEN CAST((ISNULL(d.X1,0)+ISNULL(d.X2,0)+ISNULL(d.X3,0)) / 3.0 AS DECIMAL(7,4))
             ELSE d.Avg
        END AS Avg,
        CASE WHEN d.Process = N'Oil amount after oil filled' AND @Head IS NOT NULL
             THEN CAST((ISNULL(d.X1,0)+ISNULL(d.X2,0)+ISNULL(d.X3,0)) / 3.0 AS DECIMAL(7,4))
             ELSE d.Value
        END AS Value
    FROM dbo.OfflineData_F d
    WHERE d.Process        = @DbProcess
      AND d.SpecOfflineID  = @SpecOfflineID
      AND (@FilterStart IS NULL OR d.DateTime >= @FilterStart)
      AND (@FilterEnd   IS NULL OR d.DateTime <  DATEADD(DAY, 1, @FilterEnd))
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
    @LotMO          NVARCHAR(100) = NULL,
    @Shift          NVARCHAR(3)   = NULL,
    @SpecOfflineID  INT,
    @FullModelID    INT           = NULL,
    @Head           NVARCHAR(3)   = NULL,
    @X1             DECIMAL(7,4)  = NULL,
    @X2             DECIMAL(7,4)  = NULL,
    @X3             DECIMAL(7,4)  = NULL,
    @X4             DECIMAL(7,4)  = NULL,
    @X5             DECIMAL(7,4)  = NULL,
    @AvgOrValue     DECIMAL(7,4)
AS
BEGIN
    SET NOCOUNT ON

    DECLARE @DbProcess NVARCHAR(100) = @Process
    IF @Process = 'Oven' SET @DbProcess = 'Baking Oven'
    IF @Process = 'Frige' SET @DbProcess = 'Refrigerator'
    IF @Process = 'Adh' SET @DbProcess = 'Adhesive amount'
    IF @Process = 'Oil' SET @DbProcess = 'Oil amount after oil filled'

    INSERT INTO dbo.OfflineData_F
        (Process, DateTime, LotMO, Shift, SpecOfflineID, FullModelID, Head,
         X1, X2, X3, X4, X5, Avg, Value)
    VALUES
        (@DbProcess, @DateTime, @LotMO, @Shift, @SpecOfflineID, @FullModelID, @Head,
         @X1, @X2, @X3, @X4, @X5, @AvgOrValue, @AvgOrValue)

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
    @Head     NVARCHAR(50)  = NULL,
    @X1       DECIMAL(7,4)  = NULL,
    @X2       DECIMAL(7,4)  = NULL,
    @X3       DECIMAL(7,4)  = NULL,
    @X4       DECIMAL(7,4)  = NULL,
    @X5       DECIMAL(7,4)  = NULL,
    @Avg      DECIMAL(7,4)  = NULL,
    @Value    DECIMAL(7,4)  = NULL
AS
BEGIN
    SET NOCOUNT ON

    DECLARE @DbProcess NVARCHAR(100) = @Process
    IF @Process = 'Oven' SET @DbProcess = 'Baking Oven'
    IF @Process = 'Frige' SET @DbProcess = 'Refrigerator'
    IF @Process = 'Adh' SET @DbProcess = 'Adhesive amount'
    IF @Process = 'Oil' SET @DbProcess = 'Oil amount after oil filled'

    UPDATE dbo.OfflineData_F
    SET
        Head  = ISNULL(@Head,  Head),
        X1    = ISNULL(@X1,   X1),
        X2    = ISNULL(@X2,   X2),
        X3    = ISNULL(@X3,   X3),
        X4    = ISNULL(@X4,   X4),
        X5    = ISNULL(@X5,   X5),
        Avg   = ISNULL(@Avg,  ISNULL(@Value, Avg)),
        Value = ISNULL(@Value, ISNULL(@Avg,  Value))
    WHERE ID      = @ID
      AND Process = @DbProcess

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

-- ════════════════════════════════════════════════════════════════
-- VERIFICATION
-- ════════════════════════════════════════════════════════════════
PRINT ''
PRINT '-- VERIFICATION --'
GO

USE [FDB_Master]
GO

SELECT 'OfflineType'       AS [Table], COUNT(*) AS [Cnt] FROM dbo.OfflineType
UNION ALL
SELECT 'OfflineModel',                 COUNT(*)          FROM dbo.OfflineModel
UNION ALL
SELECT 'OfflineSpecConfig',            COUNT(*)          FROM dbo.OfflineSpecConfig
GO

-- ตรวจสอบ Spec ที่ INSERT
SELECT ID, ProcessName, Machine,
       [Max], [Min], UCL, CL, LCL,
       [MR_Max], [MR_CL], [MR_Min],
       Unit, Frequency
FROM dbo.OfflineSpecConfig
ORDER BY ProcessName, ID
GO

-- ตรวจสอบ Model ทั้งหมด
SELECT m.ModelTypeID, t.[Type], m.ModelCoreID, m.FullModelName
FROM dbo.OfflineModel m
JOIN dbo.OfflineType t ON m.ModelTypeID = t.ID
ORDER BY m.ModelTypeID, m.ModelCoreID
GO

USE [FDB_QC]
GO

SELECT Process, COUNT(*) AS [Cnt]
FROM dbo.OfflineData_F
GROUP BY Process
ORDER BY Process
GO

-- ตรวจสอบตัวอย่าง data L/R ของ Adhesive
SELECT TOP 20
    d.ID, d.DateTime, d.Shift, d.SpecOfflineID, d.Head,
    d.X1, d.X2, d.X3, d.Avg
FROM dbo.OfflineData_F d
WHERE d.Process = N'Adhesive amount'
ORDER BY d.DateTime, d.SpecOfflineID, d.Head
GO

PRINT '============================================================'
PRINT '  SPC OFFLINE DB SETUP — COMPLETE'
PRINT '  ' + CONVERT(VARCHAR, GETDATE(), 120)
PRINT '============================================================'
GO