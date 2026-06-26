/**
 * Class AsyncBlockingQueue
 */
export default class AsyncBlockingQueue {
    constructor() {
        this.resolves = [];
        this.promises = [];
        this._queuedItems = [];
    }

    _add() {
        this.promises.push(
            new Promise(resolve => {
                this.resolves.push(resolve);
            })
        );
    }

    enqueue(item) {
        if (!this.resolves.length) this._add();
        let resolve = this.resolves.shift();
        resolve(item);
        this._queuedItems.push(item);
    }

    dequeue() {
        if (!this.promises.length) this._add();
        let promise = this.promises.shift();
        promise.then(item => {
            let idx = this._queuedItems.indexOf(item);
            if (idx >= 0) this._queuedItems.splice(idx, 1);
        });
        return promise;
    }

    isEmpty() {
        return !this.promises.length;
    }

    isBlocked() {
        return !!this.resolves.length;
    }

    clear() {
        this.promises.length = 0;
    }

    get length() {
        return (this.promises.length - this.resolves.length);
    }

    get queuedItems() {
        return this._queuedItems;
    }
}