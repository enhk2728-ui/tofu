'use strict';
import Storage from './storage.js';
import FileSaver from './vendor/FileSaver.js';
import Service from "./service.js";

const ACCOUNT_TEMPLATE = `\
<article class="media box account">
  <figure class="media-left">
    <p class="image is-64x64 avatar">
      <img src="">
    </p>
  </figure>
  <div class="media-content">
    <div class="content">
      <p>
        <strong class="username"></strong>
        <small class="user-symbol"></small><br>
        <small><span class="reg-time"></span> 加入</small><br>
        <small>备份数据更新于 <span class="backup-time"></span></small>
        <br>
      </p>
    </div>
    <div class="columns user-data"></div>
  </div>
  <div class="media-right">
    <button class="delete" title="删除备份数据"></button>
  </div>
</article>`;

const TEMPLATE_TASK = `\
<tr>
  <td width="20%" class="task-name"></td>
  <td><progress class="progress is-info"></progress></td>
</tr>`;


class AccountList {
    constructor(selector) {
        this.element = document.querySelector(selector);
    }

    async load() {
        let storage = new Storage();
        await storage.global.open();
        let accounts = await storage.global.account.toArray();
        storage.global.close();

        if (accounts.length > 0) {
            let $list = $(this.element);
            accounts.forEach(account => {
                let $account = $(ACCOUNT_TEMPLATE);
                $account.find('.image.avatar>img').attr('src', account.userInfo.avatar);
                $account.find('.username').text(account.username);
                $account.find('.user-symbol').text('@' + account.userSymbol);
                $account.find('.reg-time').text(account.userInfo.reg_time);
                $account.find('.backup-time').text(new Date(account.updated).toLocaleString());
                $account.data('user-id', account.userId);
                $account.appendTo($list);
            });
        }
    }

    async remove(userId) {
        let storage = new Storage();
        try {
            return await storage.drop(userId);
        } catch (e) {
            return false;
        }
    }

    static async render() {
        let list = new AccountList('#accounts');
        await list.load();
        $('#accounts').on('click', '.delete', async event => {
            let $account = $(event.target).parents('.account');
            let username = $account.find('.username').text();
            let userId = $account.data('user-id');
            if (!confirm(`是否要删除账号"${username}"的备份数据？`)) return false;
            if (await list.remove(userId)) {
                $account.fadeOut();
            } else {
                alert('删除失败。请在刷新页面后重试。');
                location.reload();
            }
        }).on('click', '.account .media-left, .account .media-content', event => {
            let userId = $(event.currentTarget).parents('.account').data('user-id');
            location = 'explorer.html?' + userId;
        });
    }
}


class TaskModal {
    constructor(selector) {
        this.element = document.querySelector(selector);
        this.userHomepageInput = this.element.querySelector('input[name="user-homepage"]');
    }

    static init() {
        let modal = new TaskModal('#task-modal');
        TaskModal.instance = modal;
        if (location.hash === '#new-task') {
            modal.open();
        }

        modal.element.querySelectorAll('.cancel').forEach(item => {
            item.addEventListener('click', () => modal.close());
        });

        modal.element.querySelector('.select-all').addEventListener('change', event => {
            modal.element.querySelectorAll('input[name="task"]').forEach(item => {
                if (!item.hasAttribute('disabled')) {
                    item.checked = event.target.checked;
                }
            });
        });

        modal.element.querySelector('.enable-target-user').addEventListener('click', event => {
            let doumailCheckbox = modal.element.querySelector('input[value="Doumail"]');
            let blacklistCheckbox = modal.element.querySelector('input[value="Blacklist"]');
            if (event.target.checked) {
                modal.userHomepageInput.removeAttribute('disabled');
                doumailCheckbox.checked = false;
                blacklistCheckbox.checked = false;
                doumailCheckbox.setAttribute('disabled', '');
                blacklistCheckbox.setAttribute('disabled', '');
            } else {
                modal.userHomepageInput.setAttribute('disabled', '');
                doumailCheckbox.removeAttribute('disabled');
                blacklistCheckbox.removeAttribute('disabled');
            }
        });

        modal.element.querySelector('.button.new').addEventListener('click', async () => {
            let targetUserId = null;
            if (modal.enableTargetUser) {
                targetUserId = modal.targetUserId;
                if (!targetUserId) {
                    alert('请输入正确的用户主页地址。');
                    return false;
                }
            }
            let job = await modal.createJob(targetUserId);
            if (job) {
                modal.close();
                // 在当前页面内显示进度面板，不再跳转到 options.html
                // 跳转会销毁当前页面上下文，导致 Service 实例被销毁，
                // options.html 拿到的是另一个实例，看不到 currentJob
                let service = await Service.getInstance();
                let panel = new ServicePanelInline('#service-panel', service);
                document.querySelector('#goto-service')
                    .setAttribute('href', chrome.runtime.getURL('options.html#service'));
                panel.show();
                panel.onProgress(service);
            }
        });

        return modal;
    }

    async createJob(targetUserId = null) {
        let checkedTasks = this.element.querySelectorAll('input[name="task"]:checked');
        if (checkedTasks.length === 0) {
            alert('请勾选要备份的项目。');
            return null;
        }

        let tasks = new Array(checkedTasks.length);
        for (let i = 0; i < checkedTasks.length; i ++) {
            tasks[i] = {
                name: checkedTasks[i].value,
            };
        }
        console.log("createJob tasks", tasks)
        const service = await Service.getInstance();
        console.log("createJob service", service)
        let job = await service.createJob(targetUserId, null, tasks);
        return job;
    }

    open() {
        this.element.classList.add('is-active');
    }

    close() {
        this.element.classList.remove('is-active');
    }

    get targetUserId() {
        let matches = this.userHomepageInput.value.match(/^https:\/\/www\.douban\.com\/people\/([^\/]+)\/?$/);
        if (matches) {
            return matches[1];
        }
        return null;
    }

    get enableTargetUser() {
        return this.element.querySelector('.enable-target-user').checked;
    }
}


/**
 * 备份进度面板 - 在 backup.html 内显示任务进度
 * 监听本地 Service 的 statechange/progress 事件，渲染任务进度表
 */
class ServicePanelInline {
    constructor(selector, service) {
        this.panel = document.querySelector(selector);
        this.service = service;
        this.$job = $(this.panel).find('.job');
        this.$status = $(this.panel).find('.service-status');

        service.addEventListener('statechange', event => this.onStateChange(event.target));
        service.addEventListener('progress', event => this.onProgress(event.target));
        this.onStateChange(service);
    }

    onStateChange(service) {
        let statusName;
        switch (service.status) {
            case Service.STATE_STOPPED:
                statusName = '已停止';
                break;
            case Service.STATE_START_PENDING:
                statusName = '等待任务';
                break;
            case Service.STATE_STOP_PENDING:
                statusName = '正在停止';
                break;
            case Service.STATE_RUNNING:
                statusName = '运行中';
                break;
        }
        this.$status.text(statusName);
        this.onProgress(service);
    }

    onProgress(service) {
        this.$job.empty();
        let currentJob = service.currentJob;
        if (!currentJob || !currentJob.tasks) {
            return;
        }
        for (let task of currentJob.tasks) {
            let $task = $(TEMPLATE_TASK);
            if (task === currentJob.currentTask) {
                $task.addClass('is-selected');
            }
            $task.find('.progress').val(task.completion).attr('max', task.total);
            $task.find('.task-name').text(task.name);
            $task.appendTo(this.$job);
        }
    }

    show() {
        this.panel.classList.remove('is-hidden');
    }

    hide() {
        this.panel.classList.add('is-hidden');
    }
}


class BackupDbModal {
    constructor(selector) {
        this.element = document.querySelector(selector);
        this.progressBar = this.element.querySelector('progress');
        this.message = this.element.querySelector('p');
    }

    open(message) {
        this.element.classList.add('is-active');
        this.message.innerText = message;
    }

    close() {
        this.element.classList.remove('is-active');
        this.message.innerText = '';
    }

    onProgress(progress) {
        this.progressBar.value = parseInt(progress * 100);
    }
}

class Toolbar {
    reload() {
        location.hash = '';
        location.reload();
    }

    newTask() {
        TaskModal.instance.open();
    }

    static render() {
        let toolbar = new Toolbar();
        $('#reload').click(() => toolbar.reload());
        $('#new-task').click(() => toolbar.newTask());
        $('#backup-db').click(async () => {
            if (!confirm('此操作可能需要耗时几分钟并占用大量内存。\r是否确定执行？')) return false;
            let modal = new BackupDbModal('#backup-db-modal');
            try {
                modal.open('正在备份数据库。请不要关闭当前窗口');
                let storage = new Storage();
                let blob = new Blob([await storage.dump(progress => {
                    modal.onProgress(progress);
                })], {type: "application/zip"});
                FileSaver.saveAs(blob, 'tofu-db-backup.zip');
            } catch (msg) {
                alert(msg);
            } finally {
                modal.close();
            }

        });
        $('#restore-db').change(async function () {
            let dbFile = this.files[0];
            if (!dbFile) return false;
            let modal = new BackupDbModal('#backup-db-modal');
            try {
                modal.open('正在恢复数据库。请不要关闭当前窗口');
                let storage = new Storage();
                let buffer = new Uint8Array(await dbFile.arrayBuffer());
                let result = await storage.restore(buffer, progress => {
                    modal.onProgress(progress);
                });
                var message = `成功：${result.successes.length}\n`;
                for (let success of result.successes) {
                    message += `- ${success.database}\n`;
                }
                message += `失败：${result.failures.length}\n`;
                for (let failure of result.failures) {
                    message += `- ${failure.database}：${failure.error}\n`;
                }
                setTimeout(() => {
                    alert(message);
                    location.reload();
                }, 1);
            } catch (msg) {
                alert(msg);
            } finally {
                modal.close();
            }
        });
    }
}

TaskModal.init();
AccountList.render();
Toolbar.render();
