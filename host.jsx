#target photoshop

var _APIYI_MASK_CHANNEL = "_apiyi_temp_mask";
var _apiyiPlaceParams = null;

function _apiyiFindChannel(doc, name) {
    for (var i = 0; i < doc.channels.length; i++) {
        if (doc.channels[i].name === name) {
            return doc.channels[i];
        }
    }
    return null;
}

function _apiyiAddLayerMaskFromSelection() {
    var desc = new ActionDescriptor();
    desc.putClass(charIDToTypeID("Nw  "), charIDToTypeID("Chnl"));
    var ref = new ActionReference();
    ref.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Msk "));
    desc.putReference(charIDToTypeID("At  "), ref);
    desc.putEnumerated(charIDToTypeID("Usng"), charIDToTypeID("UsrM"), charIDToTypeID("RvlS"));
    executeAction(charIDToTypeID("Mk  "), desc, DialogModes.NO);
}

function _apiyiResizeMaxEdge(doc, maxEdge) {
    var w = doc.width.as("px");
    var h = doc.height.as("px");
    var longest = w > h ? w : h;
    if (maxEdge > 0 && longest > maxEdge) {
        var scale = maxEdge / longest;
        var newW = Math.max(1, Math.round(w * scale));
        var newH = Math.max(1, Math.round(h * scale));
        doc.resizeImage(UnitValue(newW, "px"), UnitValue(newH, "px"), doc.resolution, ResampleMethod.BICUBIC);
    }
}

function _apiyiExportJpegForWeb(doc, outPath, quality) {
    if (doc.mode !== DocumentMode.RGB) {
        doc.changeMode(ChangeMode.RGB);
    }
    if (doc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
        doc.bitsPerChannel = BitsPerChannelType.EIGHT;
    }
    try {
        doc.convertProfile("sRGB IEC61966-2.1", Intent.RELATIVECOLORIMETRIC, true, false);
    } catch (profileErr) {}

    var outFile = new File(outPath);
    if (outFile.parent && !outFile.parent.exists) {
        outFile.parent.create();
    }

    var opts = new ExportOptionsSaveForWeb();
    opts.format = SaveDocumentType.JPEG;
    opts.optimized = true;
    opts.quality = quality || 82;
    opts.includeProfile = false;
    doc.exportDocument(outFile, ExportType.SAVEFORWEB, opts);
}

/**
 * 导出选区外扩后的 PNG 图像并保存原始选区至临时 Alpha 通道
 */
function exportSelection(outPath, pad) {
    var origRulerUnits = app.preferences.rulerUnits;
    var origDialogs = app.displayDialogs;
    var dupDoc = null;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        if (app.documents.length === 0) {
            return "ERR:请先在 Photoshop 中打开一个文档。";
        }

        var doc = app.activeDocument;
        var bounds;
        try {
            bounds = doc.selection.bounds;
        } catch (selErr) {
            return "ERR:当前没有有效选区，请先使用选框、套索或上方「智能选主体/背景」圈选目标区域。";
        }

        var padPx = parseInt(pad, 10);
        if (isNaN(padPx) || padPx < 0) {
            padPx = 0;
        }

        var left = Math.floor(bounds[0].as("px"));
        var top = Math.floor(bounds[1].as("px"));
        var right = Math.ceil(bounds[2].as("px"));
        var bottom = Math.ceil(bounds[3].as("px"));

        if (right <= left || bottom <= top) {
            return "ERR:选区尺寸无效，请重新圈选。";
        }

        var prevActiveChannels = doc.activeChannels;

        var oldMask = _apiyiFindChannel(doc, _APIYI_MASK_CHANNEL);
        if (oldMask !== null) {
            oldMask.remove();
        }

        var maskChannel = doc.channels.add();
        maskChannel.name = _APIYI_MASK_CHANNEL;
        doc.selection.store(maskChannel, SelectionType.REPLACE);
        doc.activeChannels = prevActiveChannels;

        var docW = Math.round(doc.width.as("px"));
        var docH = Math.round(doc.height.as("px"));

        var x1 = Math.max(0, left - padPx);
        var y1 = Math.max(0, top - padPx);
        var x2 = Math.min(docW, right + padPx);
        var y2 = Math.min(docH, bottom + padPx);
        var w = x2 - x1;
        var h = y2 - y1;

        if (w <= 0 || h <= 0) {
            return "ERR:外扩后的裁切区域无效。";
        }

        dupDoc = doc.duplicate("_apiyi_temp_export", false);
        dupDoc.flatten();

        if (dupDoc.mode !== DocumentMode.RGB) {
            dupDoc.changeMode(ChangeMode.RGB);
        }
        if (dupDoc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
            dupDoc.bitsPerChannel = BitsPerChannelType.EIGHT;
        }

        dupDoc.crop([
            UnitValue(x1, "px"),
            UnitValue(y1, "px"),
            UnitValue(x2, "px"),
            UnitValue(y2, "px")
        ]);

        try {
            dupDoc.convertProfile("sRGB IEC61966-2.1", Intent.RELATIVECOLORIMETRIC, true, false);
        } catch (profileErr) {}

        var outFile = new File(outPath);
        if (outFile.parent && !outFile.parent.exists) {
            outFile.parent.create();
        }

        var exportOpts = new ExportOptionsSaveForWeb();
        exportOpts.format = SaveDocumentType.PNG;
        exportOpts.PNG8 = false;
        exportOpts.transparency = true;
        exportOpts.interlaced = false;
        exportOpts.quality = 100;
        exportOpts.includeProfile = false;

        dupDoc.exportDocument(outFile, ExportType.SAVEFORWEB, exportOpts);
        dupDoc.close(SaveOptions.DONOTSAVECHANGES);
        dupDoc = null;

        app.activeDocument = doc;

        return '{"x":' + x1 + ',"y":' + y1 + ',"w":' + w + ',"h":' + h + '}';
    } catch (e) {
        if (dupDoc !== null) {
            try {
                dupDoc.close(SaveOptions.DONOTSAVECHANGES);
            } catch (closeErr) {}
        }
        return "ERR:" + e.message;
    } finally {
        app.preferences.rulerUnits = origRulerUnits;
        app.displayDialogs = origDialogs;
    }
}

/**
 * 导出整张画布缩略图（可选用红框标出当前局部选区位置，供全局背景感知或画风识别使用）
 */
function exportFullContext(outPath, maxEdge, rx, ry, rw, rh) {
    var origRulerUnits = app.preferences.rulerUnits;
    var origDialogs = app.displayDialogs;
    var dupDoc = null;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        if (app.documents.length === 0) {
            return "ERR:请先在 Photoshop 中打开一个文档。";
        }

        var doc = app.activeDocument;
        dupDoc = doc.duplicate("_apiyi_temp_context", false);
        dupDoc.flatten();

        if (dupDoc.mode !== DocumentMode.RGB) {
            dupDoc.changeMode(ChangeMode.RGB);
        }
        if (dupDoc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
            dupDoc.bitsPerChannel = BitsPerChannelType.EIGHT;
        }

        // 若传入了有效矩形区域，先在全图副本上画红框标出选区位置
        var x = parseFloat(rx);
        var y = parseFloat(ry);
        var w = parseFloat(rw);
        var h = parseFloat(rh);
        if (!isNaN(w) && !isNaN(h) && w > 0 && h > 0) {
            var docW = dupDoc.width.as("px");
            var docH = dupDoc.height.as("px");
            var strokePx = Math.max(3, Math.round(Math.max(docW, docH) / 260));
            var red = new SolidColor();
            red.rgb.red = 255;
            red.rgb.green = 40;
            red.rgb.blue = 40;

            var region = [
                [x, y],
                [x + w, y],
                [x + w, y + h],
                [x, y + h]
            ];
            dupDoc.selection.select(region, SelectionType.REPLACE, 0, false);
            dupDoc.selection.stroke(red, strokePx, StrokeLocation.INSIDE, ColorBlendMode.NORMAL, 100, false);
            dupDoc.selection.deselect();
        }

        var edge = parseInt(maxEdge, 10);
        if (isNaN(edge) || edge <= 0) {
            edge = 1024;
        }
        _apiyiResizeMaxEdge(dupDoc, edge);
        _apiyiExportJpegForWeb(dupDoc, outPath, 82);

        dupDoc.close(SaveOptions.DONOTSAVECHANGES);
        dupDoc = null;
        app.activeDocument = doc;
        return "OK";
    } catch (e) {
        if (dupDoc !== null) {
            try {
                dupDoc.close(SaveOptions.DONOTSAVECHANGES);
            } catch (closeErr) {}
        }
        return "ERR:" + e.message;
    } finally {
        app.preferences.rulerUnits = origRulerUnits;
        app.displayDialogs = origDialogs;
    }
}

/**
 * 从当前 PS 文档抓取参考图（若有选区则抓取选区内容，否则抓取整张画布）
 */
function exportReferenceFromPS(outPath, maxEdge) {
    var origRulerUnits = app.preferences.rulerUnits;
    var origDialogs = app.displayDialogs;
    var dupDoc = null;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        if (app.documents.length === 0) {
            return "ERR:请先在 Photoshop 中打开一个文档。";
        }

        var doc = app.activeDocument;
        var hasSel = false;
        var bounds = null;
        try {
            bounds = doc.selection.bounds;
            hasSel = true;
        } catch (selErr) {
            hasSel = false;
        }

        dupDoc = doc.duplicate("_apiyi_temp_ref", false);
        dupDoc.flatten();

        if (hasSel && bounds !== null) {
            var x1 = Math.max(0, Math.floor(bounds[0].as("px")));
            var y1 = Math.max(0, Math.floor(bounds[1].as("px")));
            var x2 = Math.min(Math.round(dupDoc.width.as("px")), Math.ceil(bounds[2].as("px")));
            var y2 = Math.min(Math.round(dupDoc.height.as("px")), Math.ceil(bounds[3].as("px")));
            if (x2 > x1 && y2 > y1) {
                dupDoc.crop([
                    UnitValue(x1, "px"),
                    UnitValue(y1, "px"),
                    UnitValue(x2, "px"),
                    UnitValue(y2, "px")
                ]);
            }
        }

        var edge = parseInt(maxEdge, 10);
        if (isNaN(edge) || edge <= 0) {
            edge = 1024;
        }
        _apiyiResizeMaxEdge(dupDoc, edge);
        _apiyiExportJpegForWeb(dupDoc, outPath, 85);

        dupDoc.close(SaveOptions.DONOTSAVECHANGES);
        dupDoc = null;
        app.activeDocument = doc;
        return hasSel ? "OK:SEL" : "OK:DOC";
    } catch (e) {
        if (dupDoc !== null) {
            try {
                dupDoc.close(SaveOptions.DONOTSAVECHANGES);
            } catch (closeErr) {}
        }
        return "ERR:" + e.message;
    } finally {
        app.preferences.rulerUnits = origRulerUnits;
        app.displayDialogs = origDialogs;
    }
}

/**
 * 调用 PS 原生「选择主体」，可选反选为「选择背景」
 */
function selectSubjectOrBackground(invertToBg) {
    var origDialogs = app.displayDialogs;
    try {
        app.displayDialogs = DialogModes.NO;

        if (app.documents.length === 0) {
            return "ERR:请先在 Photoshop 中打开一个文档。";
        }

        var doc = app.activeDocument;
        var desc = new ActionDescriptor();
        desc.putBoolean(stringIDToTypeID("sampleAllLayers"), true);
        executeAction(stringIDToTypeID("autoCutout"), desc, DialogModes.NO);

        if (invertToBg) {
            doc.selection.invert();
            return "OK:BG";
        }
        return "OK:SUBJECT";
    } catch (e) {
        return "ERR:自动选择失败（需 PS CC 2018 19.1 及以上版本，或当前画面无明显主体）：" + e.message;
    } finally {
        app.displayDialogs = origDialogs;
    }
}

/**
 * 按 0~1000 归一化坐标串 "ymin,xmin,ymax,xmax;..." 在原文档中创建选区（支持多目标合并）
 */
function selectNormalizedBoxes(boxesStr) {
    var origRulerUnits = app.preferences.rulerUnits;
    var origDialogs = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        if (app.documents.length === 0) {
            return "ERR:请先在 Photoshop 中打开一个文档。";
        }

        if (!boxesStr || boxesStr.length === 0) {
            return "ERR:未收到有效选区坐标。";
        }

        var doc = app.activeDocument;
        var docW = doc.width.as("px");
        var docH = doc.height.as("px");

        var parts = boxesStr.split(";");
        var validCount = 0;

        for (var i = 0; i < parts.length; i++) {
            var item = parts[i];
            if (!item) continue;
            var coords = item.split(",");
            if (coords.length !== 4) continue;

            var ymin = parseFloat(coords[0]);
            var xmin = parseFloat(coords[1]);
            var ymax = parseFloat(coords[2]);
            var xmax = parseFloat(coords[3]);

            if (isNaN(ymin) || isNaN(xmin) || isNaN(ymax) || isNaN(xmax)) continue;

            var x1 = Math.max(0, Math.min(docW, Math.round((xmin / 1000.0) * docW)));
            var y1 = Math.max(0, Math.min(docH, Math.round((ymin / 1000.0) * docH)));
            var x2 = Math.max(0, Math.min(docW, Math.round((xmax / 1000.0) * docW)));
            var y2 = Math.max(0, Math.min(docH, Math.round((ymax / 1000.0) * docH)));

            if (x2 <= x1 + 2 || y2 <= y1 + 2) continue;

            var region = [
                [x1, y1],
                [x2, y1],
                [x2, y2],
                [x1, y2]
            ];

            var selType = validCount === 0 ? SelectionType.REPLACE : SelectionType.EXTEND;
            doc.selection.select(region, selType, 0, false);
            validCount++;
        }

        if (validCount === 0) {
            return "ERR:AI 返回的坐标区域无效，请尝试更具体地描述目标位置。";
        }

        return "OK:" + validCount;
    } catch (e) {
        return "ERR:" + e.message;
    } finally {
        app.preferences.rulerUnits = origRulerUnits;
        app.displayDialogs = origDialogs;
    }
}

/**
 * 弹出 Photoshop 原生 Win32 ScriptUI 多行输入框（彻底绕过 PS CC 2018 CEP 8 中文输入法失效问题）
 */
function promptNativeTextInput(initialText, titleText) {
    try {
        var dlg = new Window("dialog", titleText || "输入中文修改指令");
        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.preferredSize = [420, 220];

        var tip = dlg.add("statictext", undefined, "在此使用任意中文输入法输入内容，点击【确定】自动填回插件：");
        tip.alignment = ["left", "top"];

        var edit = dlg.add("edittext", undefined, initialText || "", { multiline: true, scrolling: true });
        edit.preferredSize = [400, 130];
        edit.active = true;

        var btnRow = dlg.add("group");
        btnRow.orientation = "row";
        btnRow.alignment = ["right", "bottom"];
        var btnCancel = btnRow.add("button", undefined, "取消", { name: "cancel" });
        var btnOk = btnRow.add("button", undefined, "确定", { name: "ok" });

        var res = dlg.show();
        if (res === 1) {
            return "OK:" + edit.text;
        }
        return "CANCEL";
    } catch (e) {
        return "ERR:" + e.message;
    }
}

/**
 * 内部贴回实现，由 suspendHistory 包裹以支持单步撤销
 */
function _apiyiDoPlaceBack() {
    var p = _apiyiPlaceParams;
    var doc = app.activeDocument;
    var resDoc = null;

    try {
        var inFile = new File(p.inPath);
        if (!inFile.exists) {
            throw new Error("未找到待贴回的图片文件: " + p.inPath);
        }

        resDoc = app.open(inFile);
        resDoc.flatten();

        if (resDoc.mode !== DocumentMode.RGB && doc.mode === DocumentMode.RGB) {
            resDoc.changeMode(ChangeMode.RGB);
        }

        resDoc.resizeImage(
            UnitValue(p.w, "px"),
            UnitValue(p.h, "px"),
            doc.resolution,
            ResampleMethod.BICUBIC
        );

        resDoc.selection.selectAll();
        resDoc.selection.copy();
        resDoc.close(SaveOptions.DONOTSAVECHANGES);
        resDoc = null;

        app.activeDocument = doc;
        doc.selection.deselect();

        var newLayer = doc.paste();
        newLayer.name = "画界重构_Result";

        var lb = newLayer.bounds;
        var curX = lb[0].as("px");
        var curY = lb[1].as("px");
        var dx = p.x - curX;
        var dy = p.y - curY;
        if (dx !== 0 || dy !== 0) {
            newLayer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
        }

        var maskCh = _apiyiFindChannel(doc, _APIYI_MASK_CHANNEL);
        if (maskCh !== null) {
            doc.selection.load(maskCh, SelectionType.REPLACE);
            if (p.feather > 0) {
                doc.selection.feather(UnitValue(p.feather, "px"));
            }
            _apiyiAddLayerMaskFromSelection();
            doc.selection.deselect();
            maskCh.remove();
        }
    } catch (e) {
        if (resDoc !== null) {
            try {
                resDoc.close(SaveOptions.DONOTSAVECHANGES);
            } catch (closeErr) {}
        }
        throw e;
    }
}

/**
 * 将生成图片按坐标贴回原文档新图层，并恢复原始选区作为羽化蒙版
 */
function placeBack(inPath, x, y, w, h, feather) {
    var origRulerUnits = app.preferences.rulerUnits;
    var origDialogs = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        if (app.documents.length === 0) {
            return "ERR:原文档已关闭，无法贴回结果。";
        }

        var featherPx = parseFloat(feather);
        if (isNaN(featherPx) || featherPx < 0) {
            featherPx = 0;
        }

        _apiyiPlaceParams = {
            inPath: inPath,
            x: parseFloat(x),
            y: parseFloat(y),
            w: parseFloat(w),
            h: parseFloat(h),
            feather: featherPx
        };

        app.activeDocument.suspendHistory("画界重构 AI", "_apiyiDoPlaceBack()");
        _apiyiPlaceParams = null;

        return "OK";
    } catch (e) {
        _apiyiPlaceParams = null;
        return "ERR:" + e.message;
    } finally {
        app.preferences.rulerUnits = origRulerUnits;
        app.displayDialogs = origDialogs;
    }
}
