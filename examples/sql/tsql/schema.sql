CREATE TABLE [dbo].[customers] (
  customer_id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
  customer_name NVARCHAR(120) NOT NULL,
  active BIT NOT NULL CONSTRAINT DF_customers_active DEFAULT (1)
);
GO

CREATE TABLE [dbo].[orders] (
  order_id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
  customer_id INT NOT NULL,
  status NVARCHAR(20) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  updated_at DATETIME2 NOT NULL CONSTRAINT DF_orders_updated DEFAULT (SYSUTCDATETIME()),
  CONSTRAINT FK_orders_customers FOREIGN KEY (customer_id) REFERENCES [dbo].[customers](customer_id)
);
GO

CREATE TABLE [dbo].[order_stage] (
  order_id INT NOT NULL,
  customer_id INT NOT NULL,
  status NVARCHAR(20) NOT NULL
);
GO

CREATE VIEW [dbo].[active_customers]
AS
  SELECT customer_id, customer_name
    FROM [dbo].[customers]
   WHERE active = 1;
GO
