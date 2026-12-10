// 本文件由 npm run gen:assets 从 schemas/*.schema.json 生成，禁止手工修改。
// Schema 是唯一事实来源；修改 Schema 后重新生成，单元测试会检查两者一致。
/** 随包分发的全部 JSON Schema，按文件名排序。 */
export const BUNDLED_SCHEMAS = [
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:acceptance-criterion:1",
        "title": "AcceptanceCriterion",
        "description": "验收标准。规范类资产，引用它所属的需求。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "AcceptanceCriterion"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/acceptanceCriterionId"
            },
            "version": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/version"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "requirement": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/ref"
            },
            "title": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "statement": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
            },
            "priority": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/priority"
            },
            "verification": {
                "enum": [
                    "automated",
                    "manual",
                    "either"
                ]
            },
            "labels": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
            },
            "links": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/links"
            },
            "origin": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/origin"
            },
            "review": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/review"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "version",
            "requirement",
            "title",
            "statement",
            "origin",
            "review"
        ],
        "additionalProperties": false
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:common:1",
        "title": "AI TestOps 公共定义",
        "description": "各资产 Schema 共用的类型定义。本文件不对应任何资产文档，只被其他 Schema 通过 $ref 引用。",
        "$defs": {
            "slug": {
                "description": "局部标识：小写字母、数字和单个连字符，用于步骤、规则、配置、项目等。",
                "type": "string",
                "minLength": 1,
                "maxLength": 64,
                "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$"
            },
            "assetId": {
                "description": "任意资产的 ID，用于引用。具体种类由前缀决定。",
                "type": "string",
                "minLength": 3,
                "maxLength": 64,
                "pattern": "^(?:req|ac|tc|gate|run|exe|ev|def)-[a-z0-9]+(?:-[a-z0-9]+)*$"
            },
            "requirementId": {
                "type": "string",
                "maxLength": 64,
                "pattern": "^req-[a-z0-9]+(?:-[a-z0-9]+)*$"
            },
            "acceptanceCriterionId": {
                "type": "string",
                "maxLength": 64,
                "pattern": "^ac-[a-z0-9]+(?:-[a-z0-9]+)*$"
            },
            "testCaseId": {
                "type": "string",
                "maxLength": 64,
                "pattern": "^tc-[a-z0-9]+(?:-[a-z0-9]+)*$"
            },
            "qualityGatePolicyId": {
                "type": "string",
                "maxLength": 64,
                "pattern": "^gate-[a-z0-9]+(?:-[a-z0-9]+)*$"
            },
            "testRunId": {
                "description": "run- 加 26 位小写 Crockford Base32 ULID。",
                "type": "string",
                "pattern": "^run-[0-9a-hjkmnp-tv-z]{26}$"
            },
            "executionRecordId": {
                "type": "string",
                "pattern": "^exe-[0-9a-hjkmnp-tv-z]{26}$"
            },
            "evidenceId": {
                "type": "string",
                "pattern": "^ev-[0-9a-hjkmnp-tv-z]{26}$"
            },
            "defectId": {
                "type": "string",
                "pattern": "^def-[0-9a-hjkmnp-tv-z]{26}$"
            },
            "version": {
                "description": "内容修订号，从 1 开始。",
                "type": "integer",
                "minimum": 1,
                "maximum": 1000000
            },
            "digest": {
                "description": "sha256: 加 64 位小写十六进制。",
                "type": "string",
                "pattern": "^sha256:[0-9a-f]{64}$"
            },
            "timestamp": {
                "description": "带时区的 RFC 3339 日期时间。",
                "type": "string",
                "format": "date-time",
                "maxLength": 64
            },
            "shortText": {
                "description": "单行文本，不含控制字符。",
                "type": "string",
                "minLength": 1,
                "maxLength": 200,
                "pattern": "^[^\\u0000-\\u001f\\u007f]*$"
            },
            "text": {
                "description": "多行文本，允许换行和制表符，不含其他控制字符。",
                "type": "string",
                "minLength": 1,
                "maxLength": 20000,
                "pattern": "^[^\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]*$"
            },
            "uri": {
                "description": "外部地址，只做格式检查，产品不会访问。",
                "type": "string",
                "format": "uri",
                "maxLength": 2048
            },
            "labels": {
                "type": "array",
                "maxItems": 50,
                "uniqueItems": true,
                "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64,
                    "pattern": "^[a-z0-9][a-z0-9._:-]*$"
                }
            },
            "priority": {
                "enum": [
                    "critical",
                    "high",
                    "medium",
                    "low"
                ]
            },
            "severity": {
                "enum": [
                    "critical",
                    "major",
                    "minor",
                    "trivial"
                ]
            },
            "testType": {
                "enum": [
                    "ui",
                    "api",
                    "e2e",
                    "manual"
                ]
            },
            "evidenceType": {
                "enum": [
                    "screenshot",
                    "video",
                    "trace",
                    "log",
                    "network",
                    "dom-snapshot",
                    "report",
                    "other"
                ]
            },
            "testStatus": {
                "description": "执行记录的最终状态。只有 Passed 计为通过。",
                "enum": [
                    "Passed",
                    "Failed",
                    "Error",
                    "Blocked",
                    "Skipped",
                    "Not Run",
                    "Flaky"
                ]
            },
            "attemptStatus": {
                "description": "单次尝试的状态。",
                "enum": [
                    "Passed",
                    "Failed",
                    "Error",
                    "Blocked",
                    "Skipped"
                ]
            },
            "stepStatus": {
                "description": "步骤状态。",
                "enum": [
                    "Passed",
                    "Failed",
                    "Error",
                    "Blocked",
                    "Skipped",
                    "Not Run"
                ]
            },
            "actor": {
                "description": "参与者：人、AI 或确定性程序。",
                "type": "object",
                "properties": {
                    "type": {
                        "enum": [
                            "human",
                            "ai",
                            "program"
                        ]
                    },
                    "id": {
                        "$ref": "#/$defs/shortText"
                    },
                    "name": {
                        "$ref": "#/$defs/shortText"
                    },
                    "tool": {
                        "$ref": "#/$defs/shortText"
                    },
                    "model": {
                        "$ref": "#/$defs/shortText"
                    }
                },
                "required": [
                    "type",
                    "id"
                ],
                "additionalProperties": false
            },
            "humanActor": {
                "description": "必须是人类的参与者，用于批准与确认。",
                "type": "object",
                "properties": {
                    "type": {
                        "const": "human"
                    },
                    "id": {
                        "$ref": "#/$defs/shortText"
                    },
                    "name": {
                        "$ref": "#/$defs/shortText"
                    }
                },
                "required": [
                    "type",
                    "id"
                ],
                "additionalProperties": false
            },
            "externalLink": {
                "description": "指向外部系统或其他项目的关联，产品不解析、不访问。",
                "type": "object",
                "properties": {
                    "system": {
                        "$ref": "#/$defs/slug"
                    },
                    "key": {
                        "$ref": "#/$defs/shortText"
                    },
                    "uri": {
                        "$ref": "#/$defs/uri"
                    },
                    "title": {
                        "$ref": "#/$defs/shortText"
                    }
                },
                "required": [
                    "system"
                ],
                "anyOf": [
                    {
                        "required": [
                            "key"
                        ]
                    },
                    {
                        "required": [
                            "uri"
                        ]
                    }
                ],
                "additionalProperties": false
            },
            "links": {
                "type": "array",
                "maxItems": 50,
                "items": {
                    "$ref": "#/$defs/externalLink"
                }
            },
            "ref": {
                "description": "结构化引用。只写 id 时指向最新版本。",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "#/$defs/assetId"
                    },
                    "version": {
                        "$ref": "#/$defs/version"
                    },
                    "digest": {
                        "$ref": "#/$defs/digest"
                    }
                },
                "required": [
                    "id"
                ],
                "additionalProperties": false
            },
            "pinnedRef": {
                "description": "固定引用：执行时真实使用的版本与内容摘要。",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "#/$defs/assetId"
                    },
                    "version": {
                        "$ref": "#/$defs/version"
                    },
                    "digest": {
                        "$ref": "#/$defs/digest"
                    }
                },
                "required": [
                    "id",
                    "version",
                    "digest"
                ],
                "additionalProperties": false
            },
            "recordRef": {
                "description": "对事实记录或缺陷的引用。",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "#/$defs/assetId"
                    }
                },
                "required": [
                    "id"
                ],
                "additionalProperties": false
            },
            "reason": {
                "description": "阻塞、跳过、未执行、出错或中止的原因。",
                "type": "object",
                "properties": {
                    "category": {
                        "$ref": "#/$defs/slug"
                    },
                    "message": {
                        "$ref": "#/$defs/text"
                    }
                },
                "required": [
                    "category",
                    "message"
                ],
                "additionalProperties": false
            },
            "origin": {
                "description": "规范类资产的来源。",
                "type": "object",
                "properties": {
                    "method": {
                        "enum": [
                            "manual",
                            "ai-generated",
                            "imported"
                        ]
                    },
                    "createdBy": {
                        "$ref": "#/$defs/actor"
                    },
                    "createdAt": {
                        "$ref": "#/$defs/timestamp"
                    },
                    "importedFrom": {
                        "$ref": "#/$defs/externalLink"
                    }
                },
                "required": [
                    "method",
                    "createdBy",
                    "createdAt"
                ],
                "additionalProperties": false
            },
            "approval": {
                "description": "批准记录。批准人必须是人类；这是文件中的声明，不等同于身份认证。",
                "type": "object",
                "properties": {
                    "by": {
                        "$ref": "#/$defs/humanActor"
                    },
                    "at": {
                        "$ref": "#/$defs/timestamp"
                    },
                    "scope": {
                        "enum": [
                            "single",
                            "batch"
                        ]
                    },
                    "batchId": {
                        "$ref": "#/$defs/slug"
                    },
                    "note": {
                        "$ref": "#/$defs/text"
                    }
                },
                "required": [
                    "by",
                    "at",
                    "scope"
                ],
                "if": {
                    "properties": {
                        "scope": {
                            "const": "batch"
                        }
                    },
                    "required": [
                        "scope"
                    ]
                },
                "then": {
                    "required": [
                        "batchId"
                    ]
                },
                "additionalProperties": false
            },
            "review": {
                "description": "规范类资产的审核状态。审核信息不计入内容摘要。",
                "type": "object",
                "properties": {
                    "status": {
                        "enum": [
                            "draft",
                            "in-review",
                            "approved",
                            "rejected",
                            "deprecated"
                        ]
                    },
                    "approval": {
                        "$ref": "#/$defs/approval"
                    },
                    "note": {
                        "$ref": "#/$defs/text"
                    }
                },
                "required": [
                    "status"
                ],
                "allOf": [
                    {
                        "if": {
                            "properties": {
                                "status": {
                                    "const": "approved"
                                }
                            },
                            "required": [
                                "status"
                            ]
                        },
                        "then": {
                            "required": [
                                "approval"
                            ]
                        }
                    },
                    {
                        "if": {
                            "properties": {
                                "status": {
                                    "enum": [
                                        "draft",
                                        "in-review",
                                        "rejected"
                                    ]
                                }
                            },
                            "required": [
                                "status"
                            ]
                        },
                        "then": {
                            "not": {
                                "required": [
                                    "approval"
                                ]
                            }
                        }
                    }
                ],
                "additionalProperties": false
            }
        }
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:defect:1",
        "title": "Defect",
        "description": "缺陷。有自己的处理生命周期和内容版本；AI 的分析结论只能以未确认的分析条目存在。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "Defect"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/defectId"
            },
            "version": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/version"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "title": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "description": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
            },
            "severity": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/severity"
            },
            "status": {
                "enum": [
                    "open",
                    "confirmed",
                    "in-progress",
                    "fixed",
                    "verified",
                    "closed",
                    "rejected",
                    "duplicate"
                ]
            },
            "reportedBy": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/actor"
            },
            "reportedAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "reproduction": {
                "type": "object",
                "properties": {
                    "steps": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 200,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                        }
                    },
                    "expected": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    },
                    "actual": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    }
                },
                "required": [
                    "steps",
                    "expected",
                    "actual"
                ],
                "additionalProperties": false
            },
            "foundIn": {
                "type": "array",
                "maxItems": 200,
                "items": {
                    "$ref": "#/$defs/executionLink"
                }
            },
            "evidence": {
                "type": "array",
                "maxItems": 500,
                "items": {
                    "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
                }
            },
            "testCase": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/ref"
            },
            "requirement": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/ref"
            },
            "environment": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "analysis": {
                "type": "array",
                "maxItems": 100,
                "items": {
                    "$ref": "#/$defs/analysis"
                }
            },
            "fix": {
                "type": "object",
                "properties": {
                    "version": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    },
                    "revision": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    }
                },
                "minProperties": 1,
                "additionalProperties": false
            },
            "verification": {
                "$ref": "#/$defs/executionLink"
            },
            "duplicateOf": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
            },
            "labels": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
            },
            "links": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/links"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "version",
            "title",
            "severity",
            "status",
            "reportedBy",
            "reportedAt",
            "reproduction"
        ],
        "additionalProperties": false,
        "allOf": [
            {
                "if": {
                    "properties": {
                        "status": {
                            "const": "duplicate"
                        }
                    },
                    "required": [
                        "status"
                    ]
                },
                "then": {
                    "required": [
                        "duplicateOf"
                    ]
                }
            },
            {
                "if": {
                    "properties": {
                        "status": {
                            "const": "verified"
                        }
                    },
                    "required": [
                        "status"
                    ]
                },
                "then": {
                    "required": [
                        "verification"
                    ]
                }
            }
        ],
        "$defs": {
            "executionLink": {
                "title": "DefectExecutionLink",
                "type": "object",
                "properties": {
                    "run": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
                    },
                    "execution": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
                    }
                },
                "required": [
                    "run",
                    "execution"
                ],
                "additionalProperties": false
            },
            "analysis": {
                "title": "DefectAnalysis",
                "description": "分析条目。只有人类参与者可以把分析标为已确认。",
                "type": "object",
                "properties": {
                    "by": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/actor"
                    },
                    "at": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
                    },
                    "content": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    },
                    "confidence": {
                        "enum": [
                            "low",
                            "medium",
                            "high"
                        ]
                    },
                    "confirmed": {
                        "type": "boolean"
                    }
                },
                "required": [
                    "by",
                    "at",
                    "content",
                    "confirmed"
                ],
                "additionalProperties": false,
                "if": {
                    "properties": {
                        "confirmed": {
                            "const": true
                        }
                    },
                    "required": [
                        "confirmed"
                    ]
                },
                "then": {
                    "properties": {
                        "by": {
                            "type": "object",
                            "properties": {
                                "type": {
                                    "const": "human"
                                }
                            }
                        }
                    }
                }
            }
        }
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:evidence:1",
        "title": "Evidence",
        "description": "证据元数据。证据文件本身位于运行目录的 artifacts/ 下；写入、摘要计算与脱敏由证据能力实现。事实记录，不带审核状态。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "Evidence"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/evidenceId"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "run": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
            },
            "execution": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
            },
            "attempt": {
                "type": "integer",
                "minimum": 1,
                "maximum": 20
            },
            "step": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "assertion": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "type": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/evidenceType"
            },
            "nature": {
                "description": "raw 原始采集；derived 程序加工；ai-generated AI 生成，不能当作原始证据。",
                "enum": [
                    "raw",
                    "derived",
                    "ai-generated"
                ]
            },
            "description": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
            },
            "createdAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "recordedBy": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/actor"
            },
            "location": {
                "type": "object",
                "properties": {
                    "path": {
                        "description": "相对运行目录的位置，必须位于 artifacts/ 下；不允许绝对路径、..、反斜杠和以 . 开头的路径段。",
                        "type": "string",
                        "maxLength": 255,
                        "pattern": "^artifacts(?:/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$"
                    }
                },
                "required": [
                    "path"
                ],
                "additionalProperties": false
            },
            "mediaType": {
                "type": "string",
                "maxLength": 127,
                "pattern": "^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$"
            },
            "size": {
                "type": "integer",
                "minimum": 0
            },
            "digest": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
            },
            "redaction": {
                "type": "object",
                "properties": {
                    "status": {
                        "enum": [
                            "not-required",
                            "redacted",
                            "unredacted",
                            "pending"
                        ]
                    },
                    "method": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    }
                },
                "required": [
                    "status"
                ],
                "additionalProperties": false
            },
            "classification": {
                "enum": [
                    "public",
                    "internal",
                    "confidential",
                    "restricted"
                ]
            },
            "retainUntil": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "run",
            "type",
            "nature",
            "createdAt",
            "recordedBy",
            "location",
            "mediaType",
            "size",
            "digest",
            "redaction",
            "classification"
        ],
        "dependentRequired": {
            "attempt": [
                "execution"
            ],
            "step": [
                "attempt"
            ],
            "assertion": [
                "step"
            ]
        },
        "additionalProperties": false,
        "allOf": [
            {
                "if": {
                    "properties": {
                        "classification": {
                            "const": "public"
                        }
                    },
                    "required": [
                        "classification"
                    ]
                },
                "then": {
                    "properties": {
                        "redaction": {
                            "type": "object",
                            "properties": {
                                "status": {
                                    "enum": [
                                        "not-required",
                                        "redacted"
                                    ]
                                }
                            }
                        }
                    }
                }
            }
        ]
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:execution-record:1",
        "title": "ExecutionRecord",
        "description": "执行记录：一个用例在一次运行中、一个配置下的执行，包含全部尝试、步骤与断言。事实记录，不带审核状态。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "ExecutionRecord"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/executionRecordId"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "run": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/recordRef"
            },
            "testCase": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/pinnedRef"
            },
            "configuration": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "status": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/testStatus"
            },
            "reason": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/reason"
            },
            "executedBy": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/actor"
            },
            "recordedAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "startedAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "finishedAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "attempts": {
                "type": "array",
                "maxItems": 20,
                "items": {
                    "$ref": "#/$defs/attempt"
                }
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "run",
            "testCase",
            "configuration",
            "status",
            "executedBy",
            "recordedAt",
            "attempts"
        ],
        "additionalProperties": false,
        "allOf": [
            {
                "if": {
                    "properties": {
                        "status": {
                            "enum": [
                                "Error",
                                "Blocked",
                                "Skipped",
                                "Not Run"
                            ]
                        }
                    },
                    "required": [
                        "status"
                    ]
                },
                "then": {
                    "required": [
                        "reason"
                    ]
                }
            }
        ],
        "$defs": {
            "attempt": {
                "title": "ExecutionAttempt",
                "description": "首次执行或某次重试。编号从 1 连续递增，后续尝试不覆盖之前的尝试。",
                "type": "object",
                "properties": {
                    "number": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 20
                    },
                    "status": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/attemptStatus"
                    },
                    "startedAt": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
                    },
                    "finishedAt": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
                    },
                    "reason": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/reason"
                    },
                    "error": {
                        "type": "object",
                        "properties": {
                            "type": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                            },
                            "message": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                            }
                        },
                        "required": [
                            "message"
                        ],
                        "additionalProperties": false
                    },
                    "steps": {
                        "type": "array",
                        "maxItems": 500,
                        "items": {
                            "$ref": "#/$defs/step"
                        }
                    }
                },
                "required": [
                    "number",
                    "status",
                    "startedAt",
                    "finishedAt",
                    "steps"
                ],
                "additionalProperties": false,
                "allOf": [
                    {
                        "if": {
                            "properties": {
                                "status": {
                                    "enum": [
                                        "Blocked",
                                        "Skipped"
                                    ]
                                }
                            },
                            "required": [
                                "status"
                            ]
                        },
                        "then": {
                            "required": [
                                "reason"
                            ]
                        }
                    },
                    {
                        "if": {
                            "properties": {
                                "status": {
                                    "const": "Error"
                                }
                            },
                            "required": [
                                "status"
                            ]
                        },
                        "then": {
                            "required": [
                                "error"
                            ]
                        }
                    }
                ]
            },
            "step": {
                "title": "ExecutionStep",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "caseStep": {
                        "description": "对应测试用例中的步骤 ID。",
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "title": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    },
                    "status": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/stepStatus"
                    },
                    "assertions": {
                        "type": "array",
                        "maxItems": 500,
                        "items": {
                            "$ref": "#/$defs/assertion"
                        }
                    }
                },
                "required": [
                    "id",
                    "title",
                    "status"
                ],
                "additionalProperties": false
            },
            "assertion": {
                "title": "ExecutionAssertion",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "description": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    },
                    "expected": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    },
                    "actual": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    },
                    "passed": {
                        "type": "boolean"
                    }
                },
                "required": [
                    "id",
                    "description",
                    "expected",
                    "actual",
                    "passed"
                ],
                "additionalProperties": false
            }
        }
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:quality-gate-policy:1",
        "title": "QualityGatePolicy",
        "description": "质量门禁策略。规范类资产，只定义规则，规则的求值由门禁能力实现。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "QualityGatePolicy"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/qualityGatePolicyId"
            },
            "version": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/version"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "title": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "description": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
            },
            "rules": {
                "type": "array",
                "minItems": 1,
                "maxItems": 100,
                "items": {
                    "$ref": "#/$defs/rule"
                }
            },
            "labels": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
            },
            "links": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/links"
            },
            "origin": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/origin"
            },
            "review": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/review"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "version",
            "title",
            "rules",
            "origin",
            "review"
        ],
        "additionalProperties": false,
        "$defs": {
            "priorities": {
                "type": "array",
                "minItems": 1,
                "uniqueItems": true,
                "items": {
                    "$ref": "urn:ai-testops:schema:common:1#/$defs/priority"
                }
            },
            "rule": {
                "title": "QualityGateRule",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "type": {
                        "enum": [
                            "cases-passed",
                            "requirements-covered",
                            "status-limit",
                            "no-open-defects",
                            "required-evidence"
                        ]
                    },
                    "level": {
                        "enum": [
                            "blocking",
                            "warning"
                        ]
                    },
                    "description": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    },
                    "params": {
                        "type": "object"
                    }
                },
                "required": [
                    "id",
                    "type",
                    "level",
                    "params"
                ],
                "additionalProperties": false,
                "allOf": [
                    {
                        "if": {
                            "properties": {
                                "type": {
                                    "const": "cases-passed"
                                }
                            },
                            "required": [
                                "type"
                            ]
                        },
                        "then": {
                            "properties": {
                                "params": {
                                    "$ref": "#/$defs/casesPassedParams"
                                }
                            }
                        }
                    },
                    {
                        "if": {
                            "properties": {
                                "type": {
                                    "const": "requirements-covered"
                                }
                            },
                            "required": [
                                "type"
                            ]
                        },
                        "then": {
                            "properties": {
                                "params": {
                                    "$ref": "#/$defs/requirementsCoveredParams"
                                }
                            }
                        }
                    },
                    {
                        "if": {
                            "properties": {
                                "type": {
                                    "const": "status-limit"
                                }
                            },
                            "required": [
                                "type"
                            ]
                        },
                        "then": {
                            "properties": {
                                "params": {
                                    "$ref": "#/$defs/statusLimitParams"
                                }
                            }
                        }
                    },
                    {
                        "if": {
                            "properties": {
                                "type": {
                                    "const": "no-open-defects"
                                }
                            },
                            "required": [
                                "type"
                            ]
                        },
                        "then": {
                            "properties": {
                                "params": {
                                    "$ref": "#/$defs/noOpenDefectsParams"
                                }
                            }
                        }
                    },
                    {
                        "if": {
                            "properties": {
                                "type": {
                                    "const": "required-evidence"
                                }
                            },
                            "required": [
                                "type"
                            ]
                        },
                        "then": {
                            "properties": {
                                "params": {
                                    "$ref": "#/$defs/requiredEvidenceParams"
                                }
                            }
                        }
                    }
                ]
            },
            "casesPassedParams": {
                "title": "CasesPassedParams",
                "description": "选中的用例在每个配置下的最终状态都必须是 Passed。",
                "type": "object",
                "properties": {
                    "priorities": {
                        "$ref": "#/$defs/priorities"
                    },
                    "labels": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
                    }
                },
                "additionalProperties": false
            },
            "requirementsCoveredParams": {
                "title": "RequirementsCoveredParams",
                "description": "选中的需求都必须有已批准的验收标准，且每条验收标准都被 Passed 的执行覆盖。",
                "type": "object",
                "properties": {
                    "priorities": {
                        "$ref": "#/$defs/priorities"
                    }
                },
                "additionalProperties": false
            },
            "statusLimitParams": {
                "title": "StatusLimitParams",
                "description": "某种非通过状态的执行数量上限。",
                "type": "object",
                "properties": {
                    "status": {
                        "enum": [
                            "Failed",
                            "Error",
                            "Blocked",
                            "Skipped",
                            "Not Run",
                            "Flaky"
                        ]
                    },
                    "max": {
                        "type": "integer",
                        "minimum": 0
                    }
                },
                "required": [
                    "status",
                    "max"
                ],
                "additionalProperties": false
            },
            "noOpenDefectsParams": {
                "title": "NoOpenDefectsParams",
                "description": "不允许存在达到该严重程度且未关闭的缺陷。",
                "type": "object",
                "properties": {
                    "minSeverity": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/severity"
                    }
                },
                "required": [
                    "minSeverity"
                ],
                "additionalProperties": false
            },
            "requiredEvidenceParams": {
                "title": "RequiredEvidenceParams",
                "description": "指定测试类型的执行必须具备的证据类型。",
                "type": "object",
                "properties": {
                    "testTypes": {
                        "type": "array",
                        "minItems": 1,
                        "uniqueItems": true,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/testType"
                        }
                    },
                    "evidenceTypes": {
                        "type": "array",
                        "minItems": 1,
                        "uniqueItems": true,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/evidenceType"
                        }
                    },
                    "statuses": {
                        "type": "array",
                        "minItems": 1,
                        "uniqueItems": true,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/testStatus"
                        }
                    }
                },
                "required": [
                    "testTypes",
                    "evidenceTypes"
                ],
                "additionalProperties": false
            }
        }
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:requirement:1",
        "title": "Requirement",
        "description": "需求。规范类资产，带内容版本与审核状态。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "Requirement"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/requirementId"
            },
            "version": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/version"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "title": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "description": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
            },
            "priority": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/priority"
            },
            "category": {
                "enum": [
                    "functional",
                    "non-functional",
                    "constraint"
                ]
            },
            "parent": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/ref"
            },
            "labels": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
            },
            "links": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/links"
            },
            "origin": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/origin"
            },
            "review": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/review"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "version",
            "title",
            "priority",
            "origin",
            "review"
        ],
        "additionalProperties": false
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:test-case:1",
        "title": "TestCase",
        "description": "测试用例。规范类资产，引用它覆盖的验收标准。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "TestCase"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/testCaseId"
            },
            "version": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/version"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "title": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "description": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
            },
            "testType": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/testType"
            },
            "priority": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/priority"
            },
            "covers": {
                "description": "覆盖的验收标准。探索性用例可以为空。",
                "type": "array",
                "maxItems": 200,
                "items": {
                    "$ref": "urn:ai-testops:schema:common:1#/$defs/ref"
                }
            },
            "preconditions": {
                "type": "array",
                "maxItems": 50,
                "items": {
                    "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                }
            },
            "steps": {
                "type": "array",
                "minItems": 1,
                "maxItems": 500,
                "items": {
                    "$ref": "#/$defs/caseStep"
                }
            },
            "automation": {
                "type": "object",
                "properties": {
                    "status": {
                        "enum": [
                            "none",
                            "planned",
                            "automated"
                        ]
                    },
                    "entry": {
                        "description": "自动化脚本相对项目根目录的位置，仅作记录，校验时不读取。",
                        "type": "string",
                        "maxLength": 255,
                        "pattern": "^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$"
                    }
                },
                "required": [
                    "status"
                ],
                "additionalProperties": false
            },
            "labels": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
            },
            "links": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/links"
            },
            "origin": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/origin"
            },
            "review": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/review"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "version",
            "title",
            "testType",
            "priority",
            "covers",
            "steps",
            "origin",
            "review"
        ],
        "additionalProperties": false,
        "$defs": {
            "caseStep": {
                "title": "TestCaseStep",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "action": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    },
                    "expected": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/text"
                    }
                },
                "required": [
                    "id",
                    "action"
                ],
                "additionalProperties": false
            }
        }
    },
    {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "urn:ai-testops:schema:test-run:1",
        "title": "TestRun",
        "description": "测试运行清单：一次完整测试运行的环境、配置矩阵、计划范围与基线版本。属于执行记录资产，是事实记录，不带审核状态。",
        "type": "object",
        "properties": {
            "schemaVersion": {
                "const": 1
            },
            "kind": {
                "const": "TestRun"
            },
            "id": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/testRunId"
            },
            "project": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "title": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
            },
            "purpose": {
                "description": "formal 可作为正式验收依据；exploratory 用于探索，可以使用草稿用例。",
                "enum": [
                    "formal",
                    "exploratory"
                ]
            },
            "stage": {
                "description": "测试阶段，例如 sit、uat、regression。",
                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
            },
            "state": {
                "enum": [
                    "running",
                    "completed",
                    "aborted"
                ]
            },
            "createdAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "startedAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "finishedAt": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
            },
            "recordedBy": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/actor"
            },
            "trigger": {
                "type": "object",
                "properties": {
                    "type": {
                        "enum": [
                            "manual",
                            "ci",
                            "schedule",
                            "agent"
                        ]
                    },
                    "by": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/actor"
                    }
                },
                "required": [
                    "type",
                    "by"
                ],
                "additionalProperties": false
            },
            "build": {
                "description": "被测对象的代码或部署版本。",
                "type": "object",
                "properties": {
                    "version": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    },
                    "revision": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    },
                    "deployment": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    }
                },
                "minProperties": 1,
                "additionalProperties": false
            },
            "environment": {
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "name": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                    },
                    "baseUrl": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/uri"
                    }
                },
                "required": [
                    "id"
                ],
                "additionalProperties": false
            },
            "configurations": {
                "type": "array",
                "minItems": 1,
                "maxItems": 100,
                "items": {
                    "$ref": "#/$defs/configuration"
                }
            },
            "plan": {
                "type": "array",
                "minItems": 1,
                "maxItems": 10000,
                "items": {
                    "$ref": "#/$defs/planItem"
                }
            },
            "baseline": {
                "description": "运行时生效的规范类资产版本。正式运行必须固定门禁策略。",
                "type": "object",
                "properties": {
                    "defectLedger": {
                        "type": "object",
                        "properties": {
                            "digest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "snapshot": {
                                "$ref": "#/$defs/defectLedger"
                            }
                        },
                        "required": [
                            "digest",
                            "snapshot"
                        ],
                        "additionalProperties": false
                    },
                    "qualityGatePolicy": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/pinnedRef"
                    },
                    "requirements": {
                        "type": "array",
                        "maxItems": 10000,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/pinnedRef"
                        }
                    },
                    "acceptanceCriteria": {
                        "type": "array",
                        "maxItems": 10000,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/pinnedRef"
                        }
                    }
                },
                "additionalProperties": false
            },
            "execution": {
                "description": "执行信息：执行引擎与版本、被执行脚本文件的摘要、重试设置。可选字段，不改变格式版本。",
                "type": "object",
                "properties": {
                    "engine": {
                        "type": "object",
                        "properties": {
                            "name": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                            },
                            "version": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                            }
                        },
                        "required": [
                            "name",
                            "version"
                        ],
                        "additionalProperties": false
                    },
                    "scripts": {
                        "type": "array",
                        "maxItems": 10000,
                        "items": {
                            "type": "object",
                            "properties": {
                                "path": {
                                    "description": "脚本相对 Playwright 配置所在目录的位置。",
                                    "type": "string",
                                    "maxLength": 255,
                                    "pattern": "^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$"
                                },
                                "digest": {
                                    "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                                },
                                "size": {
                                    "type": "integer",
                                    "minimum": 0
                                }
                            },
                            "required": [
                                "path",
                                "digest",
                                "size"
                            ],
                            "additionalProperties": false
                        }
                    },
                    "declarativeWeb": {
                        "description": "正式合成 Web 运行的计划字节摘要、审核摘要和执行范围摘要；这些标识不构成授权、身份或通过证明。",
                        "type": "object",
                        "properties": {
                            "planDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "reviewDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "executionDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "scenarioBinding": {
                                "description": "新多页面正式运行的逐轮旁车原始字节摘要和低敏镜像；旧记录可读，未锚定旁车不可归档。",
                                "type": "object",
                                "properties": {
                                    "digest": {
                                        "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                                    },
                                    "executionDigest": {
                                        "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                                    },
                                    "fixtureDigest": {
                                        "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                                    },
                                    "runnerDigest": {
                                        "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                                    },
                                    "evidencePolicyDigest": {
                                        "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                                    },
                                    "round": {
                                        "type": "integer",
                                        "minimum": 1,
                                        "maximum": 4
                                    },
                                    "maxRequests": {
                                        "type": "integer",
                                        "minimum": 1,
                                        "maximum": 32
                                    },
                                    "maxPostRequests": {
                                        "type": "integer",
                                        "minimum": 0,
                                        "maximum": 12
                                    }
                                },
                                "required": [
                                    "digest",
                                    "executionDigest",
                                    "fixtureDigest",
                                    "runnerDigest",
                                    "evidencePolicyDigest",
                                    "round",
                                    "maxRequests",
                                    "maxPostRequests"
                                ],
                                "additionalProperties": false
                            }
                        },
                        "required": [
                            "planDigest",
                            "reviewDigest",
                            "executionDigest"
                        ],
                        "additionalProperties": false
                    },
                    "declarativeApi": {
                        "description": "经过审核的声明式 API 计划原始字节摘要；运行结束后可绑定脱敏入库的唯一观测附件摘要。缺少观测不覆盖失败事实，但不得放行。",
                        "type": "object",
                        "properties": {
                            "planDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "observationDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            }
                        },
                        "required": [
                            "planDigest"
                        ],
                        "additionalProperties": false
                    },
                    "reviewedApi": {
                        "description": "固定合成 API 正式执行的材料摘要。摘要不是身份认证或通用代码执行许可。",
                        "type": "object",
                        "properties": {
                            "bindingDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "bundleDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            },
                            "sourceDigest": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/digest"
                            }
                        },
                        "required": [
                            "bindingDigest",
                            "bundleDigest",
                            "sourceDigest"
                        ],
                        "additionalProperties": false
                    },
                    "retries": {
                        "type": "integer",
                        "minimum": 0,
                        "maximum": 20
                    },
                    "timeoutMs": {
                        "type": "integer",
                        "minimum": 1
                    }
                },
                "required": [
                    "engine"
                ],
                "additionalProperties": false
            },
            "abortReason": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/reason"
            },
            "labels": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/labels"
            },
            "links": {
                "$ref": "urn:ai-testops:schema:common:1#/$defs/links"
            }
        },
        "required": [
            "schemaVersion",
            "kind",
            "id",
            "purpose",
            "state",
            "createdAt",
            "startedAt",
            "recordedBy",
            "trigger",
            "environment",
            "configurations",
            "plan"
        ],
        "additionalProperties": false,
        "allOf": [
            {
                "if": {
                    "properties": {
                        "purpose": {
                            "const": "formal"
                        }
                    },
                    "required": [
                        "purpose"
                    ]
                },
                "then": {
                    "required": [
                        "baseline"
                    ],
                    "properties": {
                        "baseline": {
                            "type": "object",
                            "required": [
                                "qualityGatePolicy"
                            ]
                        }
                    }
                }
            },
            {
                "if": {
                    "properties": {
                        "state": {
                            "enum": [
                                "completed",
                                "aborted"
                            ]
                        }
                    },
                    "required": [
                        "state"
                    ]
                },
                "then": {
                    "required": [
                        "finishedAt"
                    ]
                }
            },
            {
                "if": {
                    "properties": {
                        "state": {
                            "const": "aborted"
                        }
                    },
                    "required": [
                        "state"
                    ]
                },
                "then": {
                    "required": [
                        "abortReason"
                    ]
                }
            }
        ],
        "$defs": {
            "defectLedger": {
                "title": "RunDefectLedger",
                "description": "人工申报的、该项目在指定时刻的完整缺陷台账；本地声明不是外部身份认证。",
                "type": "object",
                "properties": {
                    "schemaVersion": {
                        "const": 1
                    },
                    "version": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/version"
                    },
                    "project": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "source": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "asOf": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/timestamp"
                    },
                    "complete": {
                        "const": true
                    },
                    "review": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/review"
                    },
                    "defects": {
                        "type": "array",
                        "maxItems": 1000,
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": {
                                    "$ref": "urn:ai-testops:schema:common:1#/$defs/defectId"
                                },
                                "severity": {
                                    "$ref": "urn:ai-testops:schema:common:1#/$defs/severity"
                                },
                                "status": {
                                    "enum": [
                                        "open",
                                        "confirmed",
                                        "in-progress",
                                        "fixed",
                                        "verified",
                                        "closed",
                                        "rejected",
                                        "duplicate"
                                    ]
                                }
                            },
                            "required": [
                                "id",
                                "severity",
                                "status"
                            ],
                            "additionalProperties": false
                        }
                    }
                },
                "required": [
                    "schemaVersion",
                    "version",
                    "project",
                    "source",
                    "asOf",
                    "complete",
                    "review",
                    "defects"
                ],
                "additionalProperties": false
            },
            "configuration": {
                "title": "RunConfiguration",
                "description": "配置矩阵中的一项：浏览器、操作系统、设备与视口的组合。",
                "type": "object",
                "properties": {
                    "id": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                    },
                    "browser": {
                        "type": "object",
                        "properties": {
                            "name": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                            },
                            "version": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                            }
                        },
                        "required": [
                            "name"
                        ],
                        "additionalProperties": false
                    },
                    "os": {
                        "type": "object",
                        "properties": {
                            "name": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                            },
                            "version": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                            }
                        },
                        "required": [
                            "name"
                        ],
                        "additionalProperties": false
                    },
                    "device": {
                        "type": "object",
                        "properties": {
                            "name": {
                                "$ref": "urn:ai-testops:schema:common:1#/$defs/shortText"
                            },
                            "category": {
                                "enum": [
                                    "desktop",
                                    "mobile",
                                    "tablet"
                                ]
                            },
                            "emulated": {
                                "description": "true 表示模拟设备，不得描述为真机结果。",
                                "type": "boolean"
                            }
                        },
                        "required": [
                            "name",
                            "category",
                            "emulated"
                        ],
                        "additionalProperties": false
                    },
                    "viewport": {
                        "type": "object",
                        "properties": {
                            "width": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 20000
                            },
                            "height": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 20000
                            }
                        },
                        "required": [
                            "width",
                            "height"
                        ],
                        "additionalProperties": false
                    }
                },
                "required": [
                    "id"
                ],
                "additionalProperties": false
            },
            "planItem": {
                "title": "RunPlanItem",
                "type": "object",
                "properties": {
                    "testCase": {
                        "$ref": "urn:ai-testops:schema:common:1#/$defs/pinnedRef"
                    },
                    "configurations": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 100,
                        "uniqueItems": true,
                        "items": {
                            "$ref": "urn:ai-testops:schema:common:1#/$defs/slug"
                        }
                    }
                },
                "required": [
                    "testCase",
                    "configurations"
                ],
                "additionalProperties": false
            }
        }
    }
];
