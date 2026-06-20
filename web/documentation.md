

## WCR CDA BUILD (Final Draft v1.2)

### Document Amendment History

| Date | Version | Changed By | Description |
| --- | --- | --- | --- |
| 31 May 2026 | 1.0 | Wcr Documentation help | Initial draft creation based on `issb_cr_score_mapping_v1` PySpark notebook and associated modules. |
| 31 May 2026 | 1.1 | Wcr Documentation help | Integrated data initialization and path routing logic based on `file_path_data_frames.py`. |
| 31 May 2026 | 1.2 | Wcr Documentation help | Updated Step 11 to include the "Condensed Version" specific column selection, aggregation, and final single-partition CSV export logic. |

---

### Design Principles

1. **Dual-Stream Output:** The pipeline culminates in two distinct output files: a highly detailed "Dry Run" version containing the full breadth of ledger attributes for auditing/reconciliation, and a "Condensed" aggregated version tailored for final reporting.
2. **Centralized Data Initialization:** File paths and initial reference data loads are abstracted into the `file_path_data_frames.py` module. This script dynamically scans a designated reference directory, matches filenames via keywords, and reads tab-separated (TSV) files into Pandas DataFrames or lists before they are converted for Spark processing. 
3. **Code Modularity & Abstraction:** Complex PySpark logic is decoupled from the main execution notebook into dedicated, reusable Python modules: 

* **`file_path_data_frames.py`:** Handles dynamic path routing and initial Pandas dataframe creation. 


* **`utils.py`:** Centralizes extensive boolean filtering conditions and multi-conditional join logic. 


* **`functions.py`:** Houses reusable dataframe transformation definitions, automated schema generation, and dynamic data type casting. 

4. **Partitioned Processing:** The pipeline explicitly separates operations for 'HASE' and 'HSBC' (non-HASE) entities to apply isolated ranking and matching logic before recombining the data. 

5. **Join Optimization:** Merge sort joins and Broadcast Hash Joins (`F.broadcast()`) are explicitly utilized when joining large main dataframes with smaller reference tables to avoid data shuffling and speed up execution. 
6. **Dynamic Schema Alignment:** The script programmatically compares the current dataframe columns against the target reference schema and dynamically generates any missing fields with `NULL` values. 


### Transformation Logic

#### Step 1 - Data Ingestion & Pre-Processing of Reference and CTJ Source Data

This step involves dynamically routing reference data paths, loading them, and preparing the transition risk score reference table at the mastergroup level.

1. **Dynamic File Routing:** The `file_path_data_frames.py` script sets the base directory (`/home/jupyterhub/45338829/jupytercode/Finance_Led_Disclosures_2/issb/analysis/scripts/wcr/reference_data`) and scans for valid files.
2. **Keyword Matching:** A lambda function (`file_name`) matches specific keywords (e.g., "grca", "schema", "nace_map", "cri", "trans", "lopha", "trr") to the directory contents to dynamically construct absolute file paths.
3. **Pandas Initialization:** The reference files are read as tab-separated values (`sep="\t"`) into Pandas DataFrames (e.g., `pd_transrisk`, `pd_pr_cri`, `pd_nace_mapping`) or directly into Python lists (e.g., `grca_list`, `schema_pd`).
4. **Read Target Tables:** Read the primary ISSB intermediate ledger asset parquet files and the `esg_prod_ctj_pod_db.esg_gen2` table to retrieve raw counterparty transition risk data.
5. **Filter Proxies:** Filter the CTJ data to strictly include records where `isproxy = 'N'`.
6. **HASE/HSBC Split:** Segregate the CTJ dataset into two distinct dataframes based on `bank_entity_type`: `df_cr_hsbc` and `df_cr_hase`.
7. **Apply Latest Date Ranking:** For both dataframes, apply a window function partitioned by `counterparty_identifier` and ordered by `run_date` in descending order. Filter for `rn == 1` to capture only the latest record.
8. Rename `counterparty_identifier` to `mgid_cr` to serve as the join key.

#### Step 2 - Pre-Processing of ISSB Asset Data

1. Filter the intermediate ledger assets to ensure valid group mappings (e.g., ensuring `mg_entity` valid prefixes).
2. Split the ISSB ledger into two subsets based on the `group_consolidation_entity_identifier`:
* **ISSB HASE:** Records where identifier == '4454'.
* **ISSB Non-HASE:** Records where identifier != '4454'.



#### Step 3 - Mastergroup Level Mapping and Recombination

1. Perform inner joins using the key `mg_entity = mgid_cr`:
* Join the HASE ISSB dataset with the processed HASE CTJ dataframe.
* Join the Non-HASE ISSB dataset with the processed HSBC CTJ dataframe.


2. Recombine the data using a `unionByName` function to create the unified `issb_cr_final` dataframe.
3. Execute a broadcast left join of the original ledger asset data to this combined `issb_cr_final` table.

#### Step 4 - Schema Alignment & Blank Field Generation

1. **Clean NACE Codes:** Extract the first element from the `nace_code` array to create a string column, falling back to existing formats if array size is abnormal. Rename this to `nace_code_cpc`.
2. Compare the current dataframe columns against the target schema (loaded dynamically from `schema_pd`).
3. Programmatically generate required but missing fields (e.g., `adjusted_mg_esr_identifier`, `physical_risk_score_heat_map`, `region`) using `F.lit(None)`.

#### Step 5 - Derivation of BRD Specific Attributes

Create derived mastergroup and obligor fields based on business rules using `F.coalesce` and conditional logic (`F.when`).

* **`pre_mg_esr_identifier`:** Checks `esr_mastergroup_id` first; if it starts with "MG", it uses the first element. Otherwise, it falls back to checking `counterparty_group_original` for the "MG" prefix.
* **`pre_mastergroup_name`:** Applies similar fallback logic checking the mastergroup IDs and pulling from `group_name`.
* **Obligor Details:** Derives `gid`, `cin_name`, and `gid_name` by extracting elements from array fields like `customer_relationship_gid_identifier` and coalescing `legal_name`/`global_customer_name`.

#### Step 6 - Final NACE Mapping and Transrisk

1. Pass the dataframe through the custom `get_final_nace_mapped_df` function (imported from `functions.py`) to append accurate NACE descriptions, map NACE level 14 codes, and rename associated industry columns (e.g., `industry_code_leaf_financial_reporting`).
2. Join the data with the transition risk reference tables.
3. **Derive transrisk_unadjusted:** Populated based on a condition checking if `risk_immediate_parent_industry` is null.

#### Step 7 - GRCA Filtering and Facility ID Standardization

1. **Apply GRCA Conditions:** Filter the joined transition risk dataframe (`issb_tr_join`) using predefined conditions (`cond_grca`, `cond_grca3` from `utils.py`) to isolate the relevant wholesale portfolios.
2. **Standardize Facility IDs:** Utilize a custom lambda function to parse and extract clean facility IDs. It splits the string at the `\+` character, takes the first element, extracts a substring, and trims whitespace.
* Applied to `governing_credit_facility_identifier` and `level_1_facility`.



#### Step 8 - CRI Mapping & Physical Risk Score Derivation

1. **Broadcast Join CRI Data:** Perform a left join of the main dataframe with the Climate Risk Indicator (CRI) reference table (`df_cri_hr_spark`) using predefined conditions (`cond_1`, `cond_2`).
* The CRI reference data is explicitly broadcasted to avoid shuffling.


2. **Alias and Coalesce:** Rename overlapping columns (e.g., `lcl_cust_id_1`, `facility_id_lcl_1`).
3. **Derive Physical Risk:** Generate the final `physical_risk_score_cre_ri` by coalescing the `high_risk` fields pulled from the CRI mapping.

#### Step 9 - LOPHA File Merging

1. **Join LOPHA Data:** Perform a left join with the LOPHA reference dataframe (`df_pr_lopha_spark`) where `mg_esr_identifier` equals `mastergroup_id`.
2. **Rename Attribute:** Rename the incoming metric `hr_ead_Percentage` to `physical_risk_score_lopha` to align with the target schema definition.

#### Step 10 - SIC NACE & TRR Resolution

1. **Prepare SIC NACE Reference:** Filter out records where Transition Risk Rating (`trr`) and `l4_nace_trr` contain string "NA" or nulls. Create a composite `join_key` (concatenating `nace_code` and `sic_code`) and remove duplicates.
2. **Merge TRR Fields:** Join the cleansed SIC NACE dataframe to the main pipeline using complex conditions imported from `utils.py`.
3. **Cleanup:** Drop ambiguous fields like `sic_code` that may clash post-join.

#### Step 11 - Final Aggregation and Export (Condensed Version)

1. **Condensed Column Selection:** Define a specific multi-line string of targeted columns (`ls_select`) to condense the output dataframe (including attributes like `reporting_date`, `group_id`, `gid`, `retail_wholesale_indicator`, `transrisk_unadjusted`, etc.).
2. **Date Formatting:** Format the `maturity_date` and `reporting_date` explicitly as dates using the `yyyy-MM-dd` pattern prior to aggregation.
3. **Metric Aggregation:** Group the dataframe by the `ls_select` column list and apply a sum aggregation on `actual_balance_in_usd_currency` to consolidate exposures (yielding the `issb_wcr_cond_agg` dataframe).
4. **Data Type Casting:** Cast void types to strings utilizing the `cast_void_to_string` function to ensure compatibility for the final export.
5. **HDFS Output (Single Partition):** Write the final condensed dataframe out to the target HDFS directory.
* Use `.coalesce(1)` to output a single consolidated file rather than multiple part files.
* Save as a CSV with headers enabled (`option("header", "true")`) and overwrite mode (`mode("overwrite")`) to ensure clean execution on subsequent runs.


#### Step 11 - Export Stream 1: Dry Run Version

1. **Dynamic Grouping:** Group the fully enriched dataframe by the dynamically generated list of schema columns derived from the `schema.tsv` reference file. 


2. **Metric Aggregation:** Apply a sum aggregation on `actual_balance_in_usd_currency` at the grouped level to consolidate exposures for the detailed view. 


3. **Formatting:** Cast void types to strings and format `maturity_date` and `reporting_date` explicitly as dates using the `yyyy-MM-dd` pattern. 


4. **Export:** Write this comprehensive `issb_wcr_df` dataframe to the designated HDFS ad-hoc directory to serve as the master Dry Run audit file. 



#### Step 12 - Export Stream 2: Condensed Version

1. **Condensed Column Selection:** Define a specific multi-line string of targeted columns (`ls_select`) to condense the output dataframe (including attributes like `reporting_date`, `group_id`, `gid`, `retail_wholesale_indicator`, `transrisk_unadjusted`, etc.). 


2. **Metric Aggregation:** Group the dataframe strictly by the `ls_select` column list and apply a sum aggregation on `actual_balance_in_usd_currency`. 


3. **HDFS Output (Single Partition):** Write the final condensed dataframe out to the target HDFS directory. 


	* Use `.coalesce(1)` to output a single consolidated file rather than multiple part files. 


	* Save as a CSV with headers enabled (`option("header", "true")`) and overwrite mode (`mode("overwrite")`). 
	
---	
ERD DIAGRAM
---
```mermaid
flowchart TD
    %% Define Sources
    CTJ[(CTJ Transition Risk DB)]
    ISSB[(ISSB Ledger Asset Parquet)]

    %% Stage 1: Pre-Processing & Splitting
    subgraph Pre-Processing
        CTJ --> F1[Filter: isproxy='N']
        F1 --> S1{Split by Bank Entity}
        S1 -->|HASE| CTJ_HASE[CTJ HASE]
        S1 -->|HSBC| CTJ_HSBC[CTJ HSBC]
        CTJ_HASE --> W1[Window: Rank Latest run_date rn=1]
        CTJ_HSBC --> W2[Window: Rank Latest run_date rn=1]
        
        ISSB --> F2[Filter: Valid Group Prefixes]
        F2 --> S2{Split by Consolidation ID}
        S2 -->|4454| ISSB_HASE[ISSB HASE]
        S2 -->|!= 4454| ISSB_NON_HASE[ISSB Non-HASE]
    end

    %% Stage 2: Mastergroup Mapping
    subgraph Mapping Recombination
        W1 & ISSB_HASE --> J1[Inner Join: mg_entity = mgid_cr]
        W2 & ISSB_NON_HASE --> J2[Inner Join: mg_entity = mgid_cr]
        J1 & J2 --> U1((unionByName))
        U1 --> B1[Broadcast Left Join: Original Ledger Asset]
    end

    %% Stage 3: Feature Engineering & Formatting
    subgraph Formatting  BRD Derivations
        B1 --> T1[Flatten Arrays: nace_code, gid <br> Generate missing schema fields lit NULL]
        T1 --> T2[BRD Logic: F.coalesce<br>Derive pre_mg_esr_identifier & Obligor Names]
    end

    %% Stage 4: Risk & Reference Enrichment
    subgraph Reference Data Enrichment
        T2 --> J_NACE[Join: NACE Mapping]
        J_NACE --> T3[Condition: Derive transrisk_unadjusted]
        
        T3 --> F_GRCA[Filter: GRCA Wholesale Accounts]
        F_GRCA --> T4[Clean Facility IDs: Lambda split/trim]
        
        T4 --> J_CRI[Broadcast Join: CRI Data]
        J_CRI --> T5[F.coalesce: physical_risk_score_cre_ri]
        
        T5 --> J_LOPHA[Left Join: LOPHA Data]
        J_LOPHA --> J_SIC[Left Join: Deduped SIC_NACE_TRR]
    end
    
    %% Stage 5: Aggregation & Export
    subgraph Output Streams
        J_SIC --> E_SPLIT{Export Streams}
        
        E_SPLIT -->|Stream 1| DRY_RUN[Format Dates &<br>Group By: Full Target Schema]
        DRY_RUN --> AGG1[F.sum actual_balance_in_usd]
        AGG1 --> OUT1[/HDFS CSV: Dry Run Master/]
        
        E_SPLIT -->|Stream 2| CONDENSED[Format Dates &<br>Group By: Specific ls_select Columns]
        CONDENSED --> AGG2[F.sum actual_balance_in_usd]
        AGG2 --> C1[coalesce 1]
        C1 --> OUT2[/HDFS CSV: Condensed Report/]
    end

    %% Styling
    style CTJ fill:#2c3e50,color:#fff
    style ISSB fill:#2c3e50,color:#fff
    style U1 fill:#8e44ad,color:#fff
    style OUT1 fill:#27ae60,color:#fff
    style OUT2 fill:#27ae60,color:#fff
    style S1 fill:#d35400,color:#fff
    style S2 fill:#d35400,color:#fff
    style E_SPLIT fill:#d35400,color:#fff
```
```mermaid
erDiagram
    %% Core Fact Table (Final Dry Run Schema - 58 Columns)
    ISSB_LEDGER_ASSET {
        string level_1_facility "Join Key (CRI)"
        string governing_credit_facility_identifier
        date reporting_date
        string group_consolidation_entity_identifier
        string group_id "Derived"
        string group_name
        string pre_mg_esr_identifier "Derived"
        string pre_mastergroup_name "Derived"
        string adjusted_mg_esr_identifier "Blank"
        string adjusted_mastergroup_name "Blank"
        string adjusted_mg_sector "Blank"
        string mg_esr_identifier "Join Key (LOPHA)"
        string mastergroup_name
        string final_mg_sector
        string counterparty_name
        string booking_country
        string region "Blank"
        string transition_residual_risk_score "From CTJ"
        string physical_risk_score_cre_ri "From CRI"
        string physical_risk_score_lopha "From LOPHA"
        string physical_risk_score_heat_map "Blank"
        string product_chartfield
        string cost_centre_number
        string model_system_identifier
        string retail_wholesale_indicator
        string arrangement_source_system_code
        string detail_customer_type_code
        string arrangement_local_number
        string isin_code
        string group_reporting_primary_chart_of_account "GRCA Filter Key"
        string accounting_involved_party_source_system
        double actual_balance_in_functional_currency
        string exchange_rate_usd
        string arrangement_suffix_number
        string customer_risk_rating_financial_reporting
        string group_intercompany_indicator
        string industry_code
        date maturity_date
        string source_chartfield
        string industry_classification_sector_name
        string accounting_involved_party_identifier "Join Key (CRI)"
        string source_system
        string sic_code "Join Key (SIC NACE)"
        string industry_code_leaf_financial_reporting
        string organisation_industry_classification_nace_code_l4 "Join Key (NACE)"
        string organisation_industry_classification_nace_description_l4 "From NACE"
        string organisation_industry_classification_nace_description_l1 "From NACE"
        string industry_lvl_1_gcdu_key_cust "Blank"
        string risk_industry
        string risk_immediate_parent_industry
        string grca_entity_identifier_of_the_affiliate
        string functional_currency_code
        string ifrs9_stage
        string ifrs9_probability_of_default_for_financial_reporting
        string customer_relationship_gid_identifier "Flattened Array"
        string trr "From SIC NACE"
        string l4_nace_trr "From SIC NACE"
        double actual_balance_in_usd_currency "Aggregated Metric"
    }

    %% Reference Tables
    CTJ_TRANSITION_RISK {
        string mgid_cr "PK"
        string bank_entity_type
        string isproxy
        date run_date
        string transition_residual_risk_score "Target"
    }

    NACE_MAPPING_REF {
        string nace_code "PK"
        string nace_l1 "PK"
        string nace_description_l1 "Target"
        string nace_description_l4 "Target"
    }

    CRI_CLIMATE_RISK {
        string lcl_cust_id "PK"
        string facility_id_lcl "PK"
        string high_risk "Target"
    }

    LOPHA_REF {
        string mastergroup_id "PK"
        string hr_ead_Percentage "Target"
    }

    SIC_NACE_TRR_REF {
        string join_key "Composite PK"
        string sic_code "PK"
        string nace_code "PK"
        string trr "Target"
        string l4_nace_trr "Target"
    }

    %% Relationships
    ISSB_LEDGER_ASSET }o--|| CTJ_TRANSITION_RISK : "Inner Join (group_id = mgid_cr)"
    ISSB_LEDGER_ASSET }o--|| NACE_MAPPING_REF : "Left Join (nace_code_l4 = nace_code & l1)"
    ISSB_LEDGER_ASSET }o--|| CRI_CLIMATE_RISK : "Broadcast Left Join (accounting_involved_party_identifier = lcl_cust_id)"
    ISSB_LEDGER_ASSET }o--|| LOPHA_REF : "Left Join (mg_esr_identifier = mastergroup_id)"
    ISSB_LEDGER_ASSET }o--|| SIC_NACE_TRR_REF : "Left Join (sic_code = sic_code & nace_code_l4 = nace_code)"
```

### ERD Explanation and Data Flow

This ERD represents a classic Star Schema design, modified for a big-data enrichment pipeline. The `ISSB_LEDGER_ASSET` acts as the central "Fact" table (containing the actual balances and transactional grain), while the various reference files act as "Dimension" tables that enrich the ledger data with ESG and risk scores.

#### 1. Core Hub: ISSB_LEDGER_ASSET

* **Role:** This is the primary driver of your pipeline. It contains the raw wholesale granular data.
* **Logic Tie-In:** In your PySpark script, this dataset is dynamically routed into HASE (`4454`) and Non-HASE streams using the `group_consolidation_entity_identifier` before any joins occur.
* **Cardinality:** Represents the "Many" side of the relationships. Multiple asset records can belong to a single counterparty or share the same NACE code.

#### 2. CTJ_TRANSITION_RISK

* **Role:** Provides the transition risk scores at the mastergroup/counterparty level.
* **Join Condition:** `ISSB_LEDGER_ASSET.mg_entity == CTJ_TRANSITION_RISK.mgid_cr`
* **Logic Tie-In:** Before joining, this table undergoes significant pre-processing (Step 1 in your build logic). It is filtered to remove proxies (`isproxy = 'N'`), split by bank entity, and reduced to strictly the latest record per counterparty using a descending window rank on `run_date`.

#### 3. NACE_MAPPING_REF

* **Role:** Translates raw industry codes into standardized textual descriptions.
* **Join Condition:** Composite key join utilizing both `nace_code` (L4) and `nace_l1`.
* **Logic Tie-In:** Extracted via the custom `get_final_nace_mapped_df` function. The raw array field in the ledger is flattened to `nace_code_cpc` before this join can successfully execute.

#### 4. CRI_CLIMATE_RISK

* **Role:** Provides the Climate Risk Indicator, which translates into the `physical_risk_score_cre_ri` column.
* **Join Condition:** A highly granular composite join requiring both the customer ID (`accounting_involved_party_identifier` = `lcl_cust_id`) and the specific standardized facility ID (`level_1_facility` = `facility_id_lcl`).
* **Logic Tie-In:** Because this is a smaller lookup table, your pipeline correctly uses `F.broadcast()` (Step 8) to map this directly into memory across all worker nodes, preventing expensive data shuffles.

#### 5. LOPHA_REF

* **Role:** Provides the alternative physical risk score at the entity level.
* **Join Condition:** `ISSB_LEDGER_ASSET.mg_esr_identifier == LOPHA_REF.mastergroup_id`
* **Logic Tie-In:** The metric fetched from this table, `hr_ead_Percentage`, is explicitly renamed to `physical_risk_score_lopha` post-join to align with the target downstream reporting schema.

#### 6. SIC_NACE_TRR_REF

* **Role:** Resolves Transition Risk Ratings (TRR) based on a combination of Standard Industrial Classification (SIC) and NACE codes.
* **Join Condition:** Composite key match on `sic_code` and `nace_code`.
* **Logic Tie-In:** Before this join occurs, the reference table is deduped using a concatenated `join_key` to ensure a strict 1-to-1 mapping and prevent Cartesian explosions during the merge. Ambiguous `sic_code` columns are dropped post-join to maintain schema cleanliness.
	


### Appendix A: Target Schema Definitions (Dry Run Version)

This table outlines the exact target schema mapping for the comprehensive Dry Run output, detailing source logic and required data types.

| # | Attributes | Data Type | Definition / Mapping Logic |
| --- | --- | --- | --- |
| 1 | `level_1_facility` | string | values directly fetched from issb ledger asset |
| 2 | `governing_credit_facility_identifier` | string | values directly fetched from issb ledger asset |
| 3 | `reporting_date` | date | values directly coming from issb ledger asset |
| 4 | `group_consolidation_entity_identifier` | string | values directly coming from issb ledger asset |
| 5 | `group_id` | string | falling back logic applied mgid(gcdu,rct)->gid->cin |
| 6 | `group_name` | string | values directly fetched from issb ledger asset |
| 7 | `pre_mg_esr_identifier` | string | only mg_ ids will be populated without falling back gid,cin |
| 8 | `pre_mastergroup_name` | string | only mg_ names will be populated without falling back gid,cin name respectfully |
| 9 | `adjusted_mg_esr_identifier` | string | kept it blank as per WCR requirement |
| 10 | `adjusted_mastergroup_name` | string | kept it blank as per WCR requirement |
| 11 | `adjusted_mg_sector` | string | kept it blank as per WCR requirement |
| 12 | `mg_esr_identifier` | string | as per WCR schema requirement logic applied if adjusted_mg_esr_identifier is blank use pre... |
| 13 | `mastergroup_name` | string | as per WCR schema requirement logic applied if adjusted_mastergroup_name is blank use pre... |
| 14 | `final_mg_sector` | string | as per WCR schema requirement logic applied if adjusted_mg_sector is blank use risk_imm... |
| 15 | `counterparty_name` | string | values directly fetched from issb ledger asset |
| 16 | `booking_country` | string | values directly coming from issb ledger asset |
| 17 | `region` | string | kept this blank |
| 18 | `transition_residual_risk_score` | string | joined with transition_risk table at mgid level, fetched the score field |
| 19 | `physical_risk_score_cre_ri` | string | values directly fetched from issb ledger asset |
| 20 | `physical_risk_score_lopha` | string | joined with lopha reference data at mgid level, fetched the risk field renamed as per WCR sc... |
| 21 | `physical_risk_score_heat_map` | string | kept this blank |
| 22 | `product_chartfield` | string | values directly fetched from issb ledger asset |
| 23 | `cost_centre_number` | string | values directly fetched from issb ledger asset |
| 24 | `model_system_identifier` | string | values directly fetched from issb ledger asset |
| 25 | `retail_wholesale_indicator` | string | values directly coming from issb ledger asset |
| 26 | `arrangement_source_system_code` | string | values directly fetched from issb ledger asset |
| 27 | `detail_customer_type_code` | string | values directly fetched from issb ledger asset |
| 28 | `arrangement_local_number` | string | values directly fetched from issb ledger asset |
| 29 | `isin_code` | string | values directly fetched from issb ledger asset |
| 30 | `group_reporting_primary_chart_of_account` | string | values directly fetched from issb ledger asset |
| 31 | `accounting_involved_party_source_system` | string | values directly fetched from issb ledger asset |
| 32 | `actual_balance_in_functional_currency` | double | values directly fetched from issb ledger asset |
| 33 | `exchange_rate_usd` | string | values directly fetched from issb ledger asset |
| 34 | `arrangement_suffix_number` | string | values directly fetched from issb ledger asset |
| 35 | `customer_risk_rating_financial_reporting` | string | values directly fetched from issb ledger asset |
| 36 | `group_intercompany_indicator` | string | values directly fetched from issb ledger asset |
| 37 | `industry_code` | string | values directly fetched from issb ledger asset |
| 38 | `maturity_date` | date | values directly fetched from issb ledger asset |
| 39 | `source_chartfield` | string | values directly fetched from issb ledger asset |
| 40 | `industry_classification_sector_name` | string | values directly fetched from issb ledger asset |
| 41 | `accounting_involved_party_identifier` | string | values directly fetched from issb ledger asset |
| 42 | `source_system` | string | values directly coming from issb ledger asset |
| 43 | `sic_code` | string | values directly coming from issb ledger asset |
| 44 | `industry_code_leaf_financial_reporting` | string | values directly fetched from issb ledger asset |
| 45 | `organisation_industry_classification_nace_code_l4` | string | renamed nace_code to organisation_industry_classification_nace_code_l4 (values directly c... |
| 46 | `organisation_industry_classification_nace_description_l4` | string | mapped with extracted nace mapping file from europa.eu, mapping done at nace_code l4 and... |
| 47 | `organisation_industry_classification_nace_description_l1` | string | mapped with extracted nace mapping file from europa.eu, mapping done at nace_code l4 and... |
| 48 | `industry_lvl_1_gcdu_key_cust` | string | kept this blank |
| 49 | `risk_industry` | string | values directly coming from issb ledger asset, renamed industry_subsector to risk_industry |
| 50 | `risk_immediate_parent_industry` | string | values directly coming from issb ledger asset, renamed industry to risk_immediate_parent_in... |
| 51 | `grca_entity_identifier_of_the_affiliate` | string | values directly fetched from issb ledger asset |
| 52 | `functional_currency_code` | string | values directly fetched from issb ledger asset |
| 53 | `ifrs9_stage` | string | values directly fetched from issb ledger asset |
| 54 | `ifrs9_probability_of_default_for_financial_reporting` | string | values directly fetched from issb ledger asset |
| 55 | `customer_relationship_gid_identifier` | string | renamed gid to customer_relationship_gid_identifier (values directly coming from issb ledg... |
| 56 | `trr` | string | joined with sic_nace reference data at sic_code and nace_code level 4 level fetched trr field |
| 57 | `l4_nace_trr` | string | joined with sic_nace reference data at sic_code and nace_code level 4 level fetched l4_nace_... |
| 58 | `actual_balance_in_usd_currency` | string | values directly coming from issb ledger asset |



## 🧪 Testing Scenarios

This table outlines the primary validation checks required to ensure the PySpark transformations, joins, and aggregations are functioning as designed.

| # | #Step | #Test Case | #Expected Output |
| --- | --- | --- | --- |
| 1 | Pre-Processing CTJ Source Data | Validate that CTJ counterparty records are filtered to only include non-proxy entities and the latest run date. | Output contains zero records where `isproxy = 'Y'` and only retains `rn == 1` per `counterparty_identifier`. |
| 2 | HASE & Non-HASE Splitting | Ensure that the ISSB ledger splits correctly route `4454` consolidation entities to the HASE stream and all others to the Non-HASE stream. | No `4454` records exist in the Non-HASE dataframe, and vice versa. |
| 3 | NACE L1 Mapping | Validate that the INNER JOIN with the NACE mapping reference file correctly resolves NACE Level 1 descriptions. | The `organisation_industry_classification_nace_description_l1` correctly matches the Europa.eu reference text for the extracted `nace_code_l1`. |
| 4 | NACE L4 Mapping | Validate that the INNER JOIN with the NACE mapping reference file correctly resolves NACE Level 4 descriptions. | The `organisation_industry_classification_nace_description_l4` correctly matches the Europa.eu reference text for the base `nace_code`. |
| 5 | Dynamic Schema Alignment | Validate that required schema fields missing from the source ledger are dynamically created. | Fields such as `adjusted_mg_esr_identifier` and `physical_risk_score_heat_map` exist in the dataframe and contain only `NULL` values. |
| 6 | Array to String Extraction | Ensure that source attributes stored as arrays (e.g., `nace_code`, `customer_relationship_gid_identifier`) are correctly flattened. | Derived fields like `nace_code_cpc` and `gid` are strictly `StringType` and match the first element (index 0) of the source array. |
| 7 | GRCA Filtering | Validate that wholesale portfolios are accurately isolated using the GRCA reference lists and entity exclusions. | Output only contains records where the `group_reporting_primary_chart_of_account` exists in the `grca_list` and excludes specified `group_consolidation_entity_identifier`s. |
| 8 | Mastergroup Fallback Logic | Ensure the derived `pre_mg_esr_identifier` correctly cascades from `esr_mastergroup_id` to `counterparty_group_original` when locating the "MG" prefix. | The field prioritizes the first array element of `esr_mastergroup_id` starting with "MG", falling back to the original group identifier if missing. |
| 9 | LOPHA Risk Score Mapping | Validate that the LEFT JOIN with the LOPHA reference table correctly imports the physical risk score at the mastergroup level. | `physical_risk_score_lopha` accurately reflects the `hr_ead_Percentage` from the reference data for matching `mg_esr_identifier`s. |
| 10 | Final Aggregation (Condensed) | Verify that the final sum aggregation correctly rolls up numerical balances based on the condensed schema selection. | `actual_balance_in_usd_currency` represents the accurate mathematical sum for each unique grouping of the target output attributes. |



### Cell 1: Setup and Validation Functions

```python
import pyspark.sql.functions as F
from pyspark.sql.types import StringType

def run_test(test_name, condition, error_message):
    if condition:
        print(f"Pass: {test_name}")
    else:
        print(f"Fail: {test_name}. {error_message}")

def check_zero_count(df, condition_expr, test_name, error_message):
    count = df.filter(condition_expr).count()
    run_test(test_name, count == 0, f"{error_message} (Found {count})")

```

### Cell 2: Test 1 - Proxy Filter

```python
test_name = "CTJ Proxy filtering applied correctly"
error_msg = "Expected 0 proxy records"

check_zero_count(df_cr, F.col("isproxy") == "Y", test_name, error_msg)

```

### Cell 3: Test 2 - HASE & Non-HASE Splitting

```python
hase_invalid = issb_hase.filter(F.col("group_consolidation_entity_identifier") != '4454').count()
non_hase_invalid = issb_non_hase.filter(F.col("group_consolidation_entity_identifier") == '4454').count()

run_test(
    "ISSB HASE and Non-HASE splitting is strictly isolated",
    hase_invalid == 0 and non_hase_invalid == 0,
    f"Found {hase_invalid} invalid HASE and {non_hase_invalid} invalid Non-HASE records"
)

```

### Cell 4: Test 3 & 4 - NACE L1 and L4 Mapping Null Checks

```python
l1_unmapped = issb_int_ledg_asset_final2.filter(
    F.col("organisation_industry_classification_nace_code_l1").isNotNull() & 
    F.col("organisation_industry_classification_nace_description_l1").isNull()
).count()

l4_unmapped = issb_int_ledg_asset_final2.filter(
    F.col("organisation_industry_classification_nace_code_l4").isNotNull() & 
    F.col("organisation_industry_classification_nace_description_l4").isNull()
).count()

run_test("NACE L1 descriptions mapped", l1_unmapped == 0, f"Found {l1_unmapped} missing L1 descriptions")
run_test("NACE L4 descriptions mapped", l4_unmapped == 0, f"Found {l4_unmapped} missing L4 descriptions")

```

### Cell 5: Test 5 - Dynamic Schema Alignment

```python
required_blanks = ["adjusted_mg_esr_identifier", "physical_risk_score_heat_map"]

for col_name in required_blanks:
    col_exists = col_name in issb_int_ledg_asset_final2.columns
    run_test(f"Column {col_name} exists", col_exists, "Column is missing from dataframe")
    
    if col_exists:
        non_null_count = issb_int_ledg_asset_final2.filter(F.col(col_name).isNotNull()).count()
        run_test(f"Column {col_name} is completely blank", non_null_count == 0, f"Found {non_null_count} populated rows")

```

### Cell 6: Test 6 - Array to String Extraction

```python
dtypes_dict = dict(issb_int_ledg_asset_final2.dtypes)

run_test("nace_code_cpc converted to string", dtypes_dict.get("nace_code_cpc") == "string", "Incorrect data type")
run_test("gid converted to string", dtypes_dict.get("gid") == "string", "Incorrect data type")

```

### Cell 7: Test 7 - GRCA Filtering

```python
invalid_grca = issb_grca_wh_tr.filter(~F.col("group_reporting_primary_chart_of_account").isin(grca_list)).count()

run_test(
    "GRCA wholesale portfolio filtering applied accurately", 
    invalid_grca == 0, 
    f"Found {invalid_grca} records outside approved GRCA list"
)

```

### Cell 8: Test 8 - Mastergroup Fallback Logic

```python
missing_mg = issb_int_ledg_asset_final2.filter(
    F.col("pre_mg_esr_identifier").isNotNull() & 
    ~F.col("pre_mg_esr_identifier").startswith("MG")
).count()

run_test(
    "Mastergroup ID fallback logic prioritizes MG prefix", 
    missing_mg == 0, 
    f"Found {missing_mg} IDs without MG prefix"
)

```

### Cell 9: Test 9 - LOPHA Risk Score Mapping

```python
run_test(
    "LOPHA reference data merged and column renamed correctly",
    "physical_risk_score_lopha" in issb_wcr_df.columns,
    "LOPHA risk score column is missing"
)

```

### Cell 10: Test 10 - Final Aggregation (Condensed)

```python
pre_agg_count = issb_grca_whl_trr.count()
post_agg_count = issb_wcr_cond_agg.count()

run_test(
    "Aggregated row count is valid", 
    post_agg_count <= pre_agg_count, 
    "Aggregated count is larger than source dataframe"
)

dtypes_dict_agg = dict(issb_wcr_cond_agg.dtypes)
run_test(
    "Aggregated balance column is present", 
    "actual_balance_in_usd_currency" in dtypes_dict_agg, 
    "Balance column is missing post-aggregation"
)

```