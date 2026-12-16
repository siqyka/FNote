import "./settings.css";
import type { RefObject } from "react";
import { XIcon } from "../icons";
import { formatHotkey } from "./hotkey";
import type { ViewMode } from "./types";

type Props = {
  panelRef: RefObject<HTMLDivElement | null>;
  hotkey: string;
  hotkeyError: string | null;
  recording: boolean;
  viewMode: ViewMode;
  dataDir: string;
  dataDirIsDefault: boolean;
  dataDirError: string | null;
  dataDirNotice: string | null;
  dataDirBusy: boolean;
  onClose: () => void;
  onStartRecording: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onChooseDataDir: () => void;
  onResetDataDir: () => void;
};

export function SettingsPanel({
  panelRef,
  hotkey,
  hotkeyError,
  recording,
  viewMode,
  dataDir,
  dataDirIsDefault,
  dataDirError,
  dataDirNotice,
  dataDirBusy,
  onClose,
  onStartRecording,
  onChangeViewMode,
  onChooseDataDir,
  onResetDataDir,
}: Props) {
  return (
    <div className="settings-panel" ref={panelRef}>
      <div className="settings-head">
        <span>设置</span>
        <button
          className="icon-btn"
          onClick={onClose}
          aria-label="关闭设置"
        >
          <XIcon size={14} />
        </button>
      </div>
      <div className="settings-row">
        <div>
          <span className="settings-title">全局热键</span>
          <span className="settings-desc">显示 / 隐藏 FNote 的快捷键</span>
        </div>
        <div className="hotkey-current">
          {formatHotkey(hotkey).map((key) => (
            <span className="kbd" key={key}>
              {key}
            </span>
          ))}
        </div>
      </div>
      {recording ? (
        <div className="recording-box">
          按下新的组合键…
          <span>需包含 Ctrl / Alt / Shift / Win，按 Esc 取消</span>
        </div>
      ) : (
        <button
          className="primary-btn"
          onClick={onStartRecording}
        >
          更改热键
        </button>
      )}
      {hotkeyError && (
        <div className="settings-error" role="alert">
          {hotkeyError}
        </div>
      )}
      <p className="settings-tip">
        若热键被其他程序占用，请先修改或关闭占用它的程序，再回到这里重新设置。
      </p>
      <div className="settings-divider" />
      <div className="settings-row">
        <div>
          <span className="settings-title">侧栏模式</span>
          <span className="settings-desc">左侧区域的展示方式</span>
        </div>
        <div className="view-mode-switch" role="tablist" aria-label="侧栏模式">
          <button
            className={viewMode === "list" ? "active" : ""}
            onClick={() => onChangeViewMode("list")}
          >
            列表
          </button>
          <button
            className={viewMode === "category" ? "active" : ""}
            onClick={() => onChangeViewMode("category")}
          >
            分类
          </button>
        </div>
      </div>
      <div className="settings-divider" />
      <div className="settings-row settings-row-data">
        <div>
          <span className="settings-title">数据存放位置</span>
          <span className="settings-desc">笔记与备份所在的文件夹</span>
        </div>
        <button
          className="ghost-btn"
          onClick={onChooseDataDir}
          disabled={dataDirBusy}
        >
          {dataDirBusy ? "设置中…" : "更改…"}
        </button>
      </div>
      <div className="data-path" title={dataDir}>
        {dataDir || "读取中…"}
      </div>
      {!dataDirIsDefault && (
        <button
          className="link-btn"
          onClick={onResetDataDir}
          disabled={dataDirBusy}
        >
          恢复默认位置
        </button>
      )}
      {dataDirError && (
        <div className="settings-error" role="alert">
          {dataDirError}
        </div>
      )}
      {dataDirNotice && (
        <p className="settings-tip" role="status">
          {dataDirNotice}
        </p>
      )}
    </div>
  );
}
